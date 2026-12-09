import type { BridgeResult, SuiteQlResult } from '../../core/page-bridge/page-bridge';
import type { FsmDependencyCategory, FsmDependencyOccurrence, FsmExtractedDependency } from './studio-dependencies';

export type FsmDependencyStatus =
  | 'active'
  | 'inactive'
  | 'missing'
  | 'undeployed'
  | 'unverifiable';

export interface FsmValidatedDependency {
  identifier: string;
  category: FsmDependencyCategory;
  name?: string;
  status: FsmDependencyStatus;
  details?: string;
  occurrences: FsmDependencyOccurrence[];
}

export interface FsmDependencyValidationReport {
  items: FsmValidatedDependency[];
  summary: {
    total: number;
    activeCount: number;
    inactiveCount: number;
    missingCount: number;
    undeployedCount: number;
    unverifiableCount: number;
    hasWarnings: boolean;
    hasErrors: boolean;
  };
}

export type FsmQueryRunner = (query: string, pageSize?: number) => Promise<BridgeResult<SuiteQlResult>>;

export interface FsmAccountValidatorOptions {
  runQuery?: FsmQueryRunner;
  signal?: AbortSignal;
  isCurrent?: () => boolean;
  timeoutMs?: number;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function escapeSql(value: string): string {
  return value.replace(/'/g, "''").trim().toLowerCase();
}

/**
 * Validates extracted NetSuite dependencies against the live connected account
 * using read-only SuiteQL queries (via N/query).
 */
export async function validateFsmDependencies(
  dependencies: FsmExtractedDependency[],
  options: FsmAccountValidatorOptions = {},
): Promise<FsmDependencyValidationReport> {
  const current=()=>!options.signal?.aborted&&(options.isCurrent?.()??true);
  const queryRunner:FsmQueryRunner|undefined=options.runQuery?async(query,pageSize=100)=>{
    if(!current())throw new Error('Dependency validation context changed.');
    let timer:ReturnType<typeof setTimeout>|undefined;
    let onAbort:(()=>void)|undefined;
    const deadline=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(new Error('Dependency query timed out.')),Math.max(1,Math.min(options.timeoutMs??5000,5000)));
      onAbort=()=>reject(new Error('Dependency validation cancelled.'));options.signal?.addEventListener('abort',onAbort,{once:true});
    });
    try{
      const response=await Promise.race([options.runQuery!(query,pageSize),deadline]);
      if(!current())throw new Error('Dependency validation context changed.');
      if(response.ok){
        const required=query.slice('SELECT '.length,query.indexOf(' FROM ')).split(',').map(column=>column.trim().toLowerCase());
        if(!Array.isArray(response.data.columns)||!required.every(column=>response.data.columns.map(name=>name.toLowerCase()).includes(column))
          ||!Array.isArray(response.data.rows)||response.data.rows.length>=pageSize
          ||response.data.rows.some(row=>!row||typeof row!=='object'||!required.every(column=>Object.hasOwn(row,column))))throw new Error('Dependency query coverage is incomplete or unverifiable.');
        const ids=response.data.rows.map(row=>String(row.scriptid??'').toLowerCase());
        if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw new Error('Dependency query identities are ambiguous.');
        for(const flag of ['isinactive','isdeployed'])if(required.includes(flag)&&response.data.rows.some(row=>![true,false,'T','F'].includes(row[flag] as boolean|string)))throw new Error('Dependency activity is unknown.');
        if(required.includes('status')&&response.data.rows.some(row=>typeof row.status!=='string'||!row.status.trim()))throw new Error('Dependency deployment status is unknown.');
      }
      return response;
    }finally{if(timer!==undefined)clearTimeout(timer);if(onAbort)options.signal?.removeEventListener('abort',onAbort);}
  }:undefined;
  const validatedItems: FsmValidatedDependency[] = [];

  if (!queryRunner) {
    for (const dep of dependencies) {
      validatedItems.push({
        identifier: dep.identifier,
        category: dep.category,
        status: 'unverifiable',
        details: 'Non vérifié : aucun compte NetSuite connecté',
        occurrences: dep.occurrences,
      });
    }
    return {
      items: validatedItems,
      summary: {
        total: dependencies.length,
        activeCount: 0,
        inactiveCount: 0,
        missingCount: 0,
        undeployedCount: 0,
        unverifiableCount: dependencies.length,
        hasWarnings: false,
        hasErrors: false,
      },
    };
  }

  // Group by category
  const byCategory = new Map<FsmDependencyCategory, FsmExtractedDependency[]>();
  for (const dep of dependencies) {
    const list = byCategory.get(dep.category) || [];
    list.push(dep);
    byCategory.set(dep.category, list);
  }

  // 1. Custom Fields
  const fields = byCategory.get('customfield') ?? [];
  if (fields.length > 0) {
    for (const chunk of chunkArray(fields, 40)) {
      const inClause = chunk.map(d => `'${escapeSql(d.identifier)}'`).join(',');
      const sql = `SELECT scriptid, name, fieldtype FROM customfield WHERE LOWER(scriptid) IN (${inClause})`;
      try {
        const response = await queryRunner(sql, 100);
        if (response.ok && Array.isArray(response.data.rows)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const row of response.data.rows) {
            const sid = String(row.scriptid ?? '').toLowerCase();
            if (sid) map.set(sid, row);
          }
          for (const dep of chunk) {
            const record = map.get(dep.identifier.toLowerCase());
            if (!record) {
              validatedItems.push({
                identifier: dep.identifier,
                category: 'customfield',
                status: 'missing',
                details: 'Custom field does not exist in account',
                occurrences: dep.occurrences,
              });
            } else {
              const name = String(record.name ?? dep.identifier);
              const fieldType = record.fieldtype ? String(record.fieldtype) : '';
              validatedItems.push({
                identifier: dep.identifier,
                category: 'customfield',
                name,
                status: 'active',
                details: fieldType ? `Custom field (${fieldType})` : 'Active custom field',
                occurrences: dep.occurrences,
              });
            }
          }
        } else {
          for (const dep of chunk) {
            validatedItems.push({
              identifier: dep.identifier,
              category: 'customfield',
              status: 'unverifiable',
              details: response.ok ? 'Unexpected response' : response.error,
              occurrences: dep.occurrences,
            });
          }
        }
      } catch (err) {
        for (const dep of chunk) {
          validatedItems.push({
            identifier: dep.identifier,
            category: 'customfield',
            status: 'unverifiable',
            details: err instanceof Error ? err.message : String(err),
            occurrences: dep.occurrences,
          });
        }
      }
    }
  }

  // 2. Custom Record Types
  const records = byCategory.get('customrecord') ?? [];
  if (records.length > 0) {
    for (const chunk of chunkArray(records, 40)) {
      const inClause = chunk.map(d => `'${escapeSql(d.identifier)}'`).join(',');
      const sql = `SELECT scriptid, name, isinactive FROM customrecordtype WHERE LOWER(scriptid) IN (${inClause})`;
      try {
        const response = await queryRunner(sql, 100);
        if (response.ok && Array.isArray(response.data.rows)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const row of response.data.rows) {
            const sid = String(row.scriptid ?? '').toLowerCase();
            if (sid) map.set(sid, row);
          }
          for (const dep of chunk) {
            const record = map.get(dep.identifier.toLowerCase());
            if (!record) {
              validatedItems.push({
                identifier: dep.identifier,
                category: 'customrecord',
                status: 'missing',
                details: 'Custom record type does not exist in account',
                occurrences: dep.occurrences,
              });
            } else {
              const isInactive = record.isinactive === true || record.isinactive === 'T';
              const name = String(record.name ?? dep.identifier);
              validatedItems.push({
                identifier: dep.identifier,
                category: 'customrecord',
                name,
                status: isInactive ? 'inactive' : 'active',
                details: isInactive ? 'Custom record type is marked INACTIVE' : 'Active custom record type',
                occurrences: dep.occurrences,
              });
            }
          }
        } else {
          for (const dep of chunk) {
            validatedItems.push({
              identifier: dep.identifier,
              category: 'customrecord',
              status: 'unverifiable',
              details: response.ok ? 'Unexpected response' : response.error,
              occurrences: dep.occurrences,
            });
          }
        }
      } catch (err) {
        for (const dep of chunk) {
          validatedItems.push({
            identifier: dep.identifier,
            category: 'customrecord',
            status: 'unverifiable',
            details: err instanceof Error ? err.message : String(err),
            occurrences: dep.occurrences,
          });
        }
      }
    }
  }

  // 3. Scripts
  const scripts = byCategory.get('script') ?? [];
  if (scripts.length > 0) {
    for (const chunk of chunkArray(scripts, 40)) {
      const inClause = chunk.map(d => `'${escapeSql(d.identifier)}'`).join(',');
      const sql = `SELECT scriptid, name, isinactive, scripttype FROM script WHERE LOWER(scriptid) IN (${inClause})`;
      try {
        const response = await queryRunner(sql, 100);
        if (response.ok && Array.isArray(response.data.rows)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const row of response.data.rows) {
            const sid = String(row.scriptid ?? '').toLowerCase();
            if (sid) map.set(sid, row);
          }
          for (const dep of chunk) {
            const record = map.get(dep.identifier.toLowerCase());
            if (!record) {
              validatedItems.push({
                identifier: dep.identifier,
                category: 'script',
                status: 'missing',
                details: 'Script does not exist in account',
                occurrences: dep.occurrences,
              });
            } else {
              const isInactive = record.isinactive === true || record.isinactive === 'T';
              const name = String(record.name ?? dep.identifier);
              validatedItems.push({
                identifier: dep.identifier,
                category: 'script',
                name,
                status: isInactive ? 'inactive' : 'active',
                details: isInactive ? 'Script is marked INACTIVE' : 'Active script',
                occurrences: dep.occurrences,
              });
            }
          }
        } else {
          for (const dep of chunk) {
            validatedItems.push({
              identifier: dep.identifier,
              category: 'script',
              status: 'unverifiable',
              details: response.ok ? 'Unexpected response' : response.error,
              occurrences: dep.occurrences,
            });
          }
        }
      } catch (err) {
        for (const dep of chunk) {
          validatedItems.push({
            identifier: dep.identifier,
            category: 'script',
            status: 'unverifiable',
            details: err instanceof Error ? err.message : String(err),
            occurrences: dep.occurrences,
          });
        }
      }
    }
  }

  // 4. Script Deployments
  const deployments = byCategory.get('scriptdeployment') ?? [];
  if (deployments.length > 0) {
    for (const chunk of chunkArray(deployments, 40)) {
      const inClause = chunk.map(d => `'${escapeSql(d.identifier)}'`).join(',');
      const sql = `SELECT scriptid, title, isdeployed, status FROM scriptdeployment WHERE LOWER(scriptid) IN (${inClause})`;
      try {
        const response = await queryRunner(sql, 100);
        if (response.ok && Array.isArray(response.data.rows)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const row of response.data.rows) {
            const sid = String(row.scriptid ?? '').toLowerCase();
            if (sid) map.set(sid, row);
          }
          for (const dep of chunk) {
            const record = map.get(dep.identifier.toLowerCase());
            if (!record) {
              validatedItems.push({
                identifier: dep.identifier,
                category: 'scriptdeployment',
                status: 'missing',
                details: 'Script deployment does not exist in account',
                occurrences: dep.occurrences,
              });
            } else {
              const isDeployed = record.isdeployed === true || record.isdeployed === 'T';
              const statusVal = String(record.status ?? '').toUpperCase();
              const isReady = isDeployed && statusVal === 'RELEASED';
              const title = String(record.title ?? dep.identifier);
              validatedItems.push({
                identifier: dep.identifier,
                category: 'scriptdeployment',
                name: title,
                status: !isDeployed ? 'inactive' : isReady ? 'active' : 'undeployed',
                details: !isDeployed ? 'Deployment is NOT DEPLOYED' : `Deployment status: ${statusVal}`,
                occurrences: dep.occurrences,
              });
            }
          }
        } else {
          for (const dep of chunk) {
            validatedItems.push({
              identifier: dep.identifier,
              category: 'scriptdeployment',
              status: 'unverifiable',
              details: response.ok ? 'Unexpected response' : response.error,
              occurrences: dep.occurrences,
            });
          }
        }
      } catch (err) {
        for (const dep of chunk) {
          validatedItems.push({
            identifier: dep.identifier,
            category: 'scriptdeployment',
            status: 'unverifiable',
            details: err instanceof Error ? err.message : String(err),
            occurrences: dep.occurrences,
          });
        }
      }
    }
  }

  // 5. Workflows
  const workflows = byCategory.get('workflow') ?? [];
  if (workflows.length > 0) {
    for (const chunk of chunkArray(workflows, 40)) {
      const inClause = chunk.map(d => `'${escapeSql(d.identifier)}'`).join(',');
      const sql = `SELECT scriptid, name, isinactive FROM workflow WHERE LOWER(scriptid) IN (${inClause})`;
      try {
        const response = await queryRunner(sql, 100);
        if (response.ok && Array.isArray(response.data.rows)) {
          const map = new Map<string, Record<string, unknown>>();
          for (const row of response.data.rows) {
            const sid = String(row.scriptid ?? '').toLowerCase();
            if (sid) map.set(sid, row);
          }
          for (const dep of chunk) {
            const record = map.get(dep.identifier.toLowerCase());
            if (!record) {
              validatedItems.push({
                identifier: dep.identifier,
                category: 'workflow',
                status: 'missing',
                details: 'Workflow does not exist in account',
                occurrences: dep.occurrences,
              });
            } else {
              const isInactive = record.isinactive === true || record.isinactive === 'T';
              const name = String(record.name ?? dep.identifier);
              validatedItems.push({
                identifier: dep.identifier,
                category: 'workflow',
                name,
                status: isInactive ? 'inactive' : 'active',
                details: isInactive ? 'Workflow is marked INACTIVE' : 'Active workflow',
                occurrences: dep.occurrences,
              });
            }
          }
        } else {
          for (const dep of chunk) {
            validatedItems.push({
              identifier: dep.identifier,
              category: 'workflow',
              status: 'unverifiable',
              details: response.ok ? 'Unexpected response' : response.error,
              occurrences: dep.occurrences,
            });
          }
        }
      } catch (err) {
        for (const dep of chunk) {
          validatedItems.push({
            identifier: dep.identifier,
            category: 'workflow',
            status: 'unverifiable',
            details: err instanceof Error ? err.message : String(err),
            occurrences: dep.occurrences,
          });
        }
      }
    }
  }

  // Syntax is not evidence of native existence for these unsupported categories.
  const others = [...(byCategory.get('file') ?? []), ...(byCategory.get('customform') ?? []), ...(byCategory.get('savedsearch') ?? [])];
  for (const dep of others) {
    validatedItems.push({
      identifier: dep.identifier,
      category: dep.category,
      status: 'unverifiable',
      details: 'Reference syntax only; native existence cannot be verified by this query contract',
      occurrences: dep.occurrences,
    });
  }

  // Calculate summary
  let activeCount = 0;
  let inactiveCount = 0;
  let missingCount = 0;
  let undeployedCount = 0;
  let unverifiableCount = 0;

  for (const item of validatedItems) {
    if (item.status === 'active') activeCount++;
    else if (item.status === 'inactive') inactiveCount++;
    else if (item.status === 'missing') missingCount++;
    else if (item.status === 'undeployed') undeployedCount++;
    else if (item.status === 'unverifiable') unverifiableCount++;
  }

  return {
    items: validatedItems,
    summary: {
      total: validatedItems.length,
      activeCount,
      inactiveCount,
      missingCount,
      undeployedCount,
      unverifiableCount,
      hasWarnings: inactiveCount > 0 || undeployedCount > 0 || unverifiableCount > 0,
      hasErrors: missingCount > 0,
    },
  };
}
