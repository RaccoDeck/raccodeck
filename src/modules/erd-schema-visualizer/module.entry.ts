import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { replaceWithIconAndText } from '../../core/icons/dom-icon';
import { t } from '../../ui/i18n';

export interface ErdField {
  description?: string;
  fkTarget?: { field: string; table: string };
  isPk?: boolean;
  name: string;
  type: string;
}

export interface ErdTable {
  category: 'Transaction' | 'Entity' | 'Item' | 'Accounting' | 'Organization';
  fields: ErdField[];
  label: string;
  name: string;
}

export const NETSUITE_ERD_TABLES: ErdTable[] = [
  {
    name: 'transaction',
    label: 'Transaction Header',
    category: 'Transaction',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'tranid', type: 'VARCHAR2', description: 'Document Number' },
      { name: 'trandate', type: 'DATE', description: 'Transaction Date' },
      { name: 'entity', type: 'INTEGER', fkTarget: { table: 'customer', field: 'id' }, description: 'Customer or Vendor ID' },
      { name: 'type', type: 'VARCHAR2', description: 'Transaction Type (e.g. SalesOrd, CustInvc)' },
      { name: 'status', type: 'VARCHAR2', description: 'Internal Status' },
      { name: 'postingperiod', type: 'INTEGER', description: 'Accounting Period ID' },
      { name: 'total', type: 'NUMBER', description: 'Transaction Amount Total' },
    ],
  },
  {
    name: 'transactionLine',
    label: 'Transaction Line Item',
    category: 'Transaction',
    fields: [
      { name: 'transaction', type: 'INTEGER', isPk: true, fkTarget: { table: 'transaction', field: 'id' }, description: 'Header Transaction ID' },
      { name: 'linesequencenumber', type: 'INTEGER', isPk: true, description: 'Line sequence key' },
      { name: 'item', type: 'INTEGER', fkTarget: { table: 'item', field: 'id' }, description: 'Item ID' },
      { name: 'quantity', type: 'NUMBER', description: 'Line Quantity' },
      { name: 'rate', type: 'NUMBER', description: 'Unit Rate' },
      { name: 'amount', type: 'NUMBER', description: 'Net Line Amount' },
      { name: 'location', type: 'INTEGER', fkTarget: { table: 'location', field: 'id' }, description: 'Fulfillment Location' },
      { name: 'mainline', type: 'VARCHAR2', description: 'Mainline flag (T/F)' },
    ],
  },
  {
    name: 'transactionAccountingLine',
    label: 'Transaction GL Impact Line',
    category: 'Accounting',
    fields: [
      { name: 'transaction', type: 'INTEGER', isPk: true, fkTarget: { table: 'transaction', field: 'id' }, description: 'Header Transaction ID' },
      { name: 'transactionline', type: 'INTEGER', isPk: true, fkTarget: { table: 'transactionLine', field: 'linesequencenumber' }, description: 'Line Item Reference' },
      { name: 'account', type: 'INTEGER', fkTarget: { table: 'account', field: 'id' }, description: 'General Ledger Account' },
      { name: 'debit', type: 'NUMBER', description: 'Debit Amount' },
      { name: 'credit', type: 'NUMBER', description: 'Credit Amount' },
      { name: 'amount', type: 'NUMBER', description: 'Signed GL Amount' },
      { name: 'posting', type: 'VARCHAR2', description: 'Posting flag (T/F)' },
    ],
  },
  {
    name: 'customer',
    label: 'Customer Entity',
    category: 'Entity',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'entityid', type: 'VARCHAR2', description: 'Entity Name / ID' },
      { name: 'companyname', type: 'VARCHAR2', description: 'Company Name' },
      { name: 'email', type: 'VARCHAR2', description: 'Primary Email' },
      { name: 'phone', type: 'VARCHAR2', description: 'Phone Number' },
      { name: 'subsidiary', type: 'INTEGER', fkTarget: { table: 'subsidiary', field: 'id' }, description: 'Primary Subsidiary' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
  {
    name: 'vendor',
    label: 'Vendor Entity',
    category: 'Entity',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'entityid', type: 'VARCHAR2', description: 'Vendor ID / Name' },
      { name: 'companyname', type: 'VARCHAR2', description: 'Company Name' },
      { name: 'email', type: 'VARCHAR2', description: 'Contact Email' },
      { name: 'subsidiary', type: 'INTEGER', fkTarget: { table: 'subsidiary', field: 'id' }, description: 'Primary Subsidiary' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
  {
    name: 'item',
    label: 'Item Master',
    category: 'Item',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'itemid', type: 'VARCHAR2', description: 'Item Name / Number' },
      { name: 'displayname', type: 'VARCHAR2', description: 'Display Name' },
      { name: 'itemtype', type: 'VARCHAR2', description: 'Item Type (InvtPart, NonInvtPart, Service)' },
      { name: 'incomeaccount', type: 'INTEGER', fkTarget: { table: 'account', field: 'id' }, description: 'Revenue / Income Account' },
      { name: 'expenseaccount', type: 'INTEGER', fkTarget: { table: 'account', field: 'id' }, description: 'COGS / Expense Account' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
  {
    name: 'account',
    label: 'General Ledger Account',
    category: 'Accounting',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'acctnumber', type: 'VARCHAR2', description: 'Account Number' },
      { name: 'acctname', type: 'VARCHAR2', description: 'Account Name' },
      { name: 'accttype', type: 'VARCHAR2', description: 'Account Type (Bank, AcctRec, Expense)' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
  {
    name: 'location',
    label: 'Inventory Location',
    category: 'Organization',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'name', type: 'VARCHAR2', description: 'Location Name' },
      { name: 'parent', type: 'INTEGER', fkTarget: { table: 'location', field: 'id' }, description: 'Parent Warehouse Location' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
  {
    name: 'subsidiary',
    label: 'Subsidiary Entity',
    category: 'Organization',
    fields: [
      { name: 'id', type: 'INTEGER', isPk: true, description: 'Internal ID' },
      { name: 'name', type: 'VARCHAR2', description: 'Subsidiary Name' },
      { name: 'currency', type: 'INTEGER', description: 'Base Currency' },
      { name: 'isinactive', type: 'VARCHAR2', description: 'Inactive flag (T/F)' },
    ],
  },
];

export function generateSuiteQlJoinQuery(tableAName: string, tableBName: string): string {
  const tableA = NETSUITE_ERD_TABLES.find((t) => t.name === tableAName);
  const tableB = NETSUITE_ERD_TABLES.find((t) => t.name === tableBName);
  if (!tableA || !tableB) return '-- Select two tables to generate join query';

  if (tableA.name === tableB.name) {
    return `SELECT 
  t.${tableA.fields[0].name},
  ${tableA.fields.slice(1, 4).map((f) => `t.${f.name}`).join(',\n  ')}
FROM ${tableA.name} t
FETCH FIRST 25 ROWS ONLY`;
  }

  if (
    new Set([tableA.name, tableB.name]).size === 2 &&
    [tableA.name, tableB.name].includes('transactionAccountingLine') &&
    [tableA.name, tableB.name].includes('transactionLine')
  ) {
    return `SELECT
  tal.transaction,
  tal.transactionline,
  tal.account,
  tal.debit,
  tal.credit,
  tl.item,
  tl.quantity
FROM transactionAccountingLine tal
JOIN transactionLine tl
  ON tl.transaction = tal.transaction
 AND tl.linesequencenumber = tal.transactionline
FETCH FIRST 25 ROWS ONLY`;
  }

  // Find direct relationship from A -> B
  const fkAtoB = tableA.fields.find((f) => f.fkTarget?.table === tableB.name);
  if (fkAtoB) {
    return `SELECT 
  a.${tableA.fields[0].name} AS ${tableA.name}_id,
  a.${tableA.fields[1]?.name || 'name'},
  b.${tableB.fields[0].name} AS ${tableB.name}_id,
  b.${tableB.fields[1]?.name || 'name'}
FROM ${tableA.name} a
JOIN ${tableB.name} b ON a.${fkAtoB.name} = b.${fkAtoB.fkTarget!.field}
FETCH FIRST 25 ROWS ONLY`;
  }

  // Find direct relationship from B -> A
  const fkBtoA = tableB.fields.find((f) => f.fkTarget?.table === tableA.name);
  if (fkBtoA) {
    return `SELECT 
  a.${tableA.fields[0].name} AS ${tableA.name}_id,
  a.${tableA.fields[1]?.name || 'name'},
  b.${tableB.fields[0].name} AS ${tableB.name}_id,
  b.${tableB.fields[1]?.name || 'name'}
FROM ${tableA.name} a
JOIN ${tableB.name} b ON b.${fkBtoA.name} = a.${fkBtoA.fkTarget!.field}
FETCH FIRST 25 ROWS ONLY`;
  }

  // If both are related via transaction (e.g. transactionLine and customer)
  if (tableA.name === 'transactionLine' && tableB.name === 'customer') {
    return `SELECT 
  t.tranid,
  t.trandate,
  c.companyname,
  tl.quantity,
  tl.amount
FROM transactionLine tl
JOIN transaction t ON tl.transaction = t.id
JOIN customer c ON t.entity = c.id
FETCH FIRST 25 ROWS ONLY`;
  }

  return `-- No reviewed direct relationship is available between ${tableA.name} and ${tableB.name}.
-- Select another pair or verify the relationship in the account-specific Records Catalog.`;
}

export const entry: FeatureEntry = {
  renderPanel(container: HTMLElement, _context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDocument = container.ownerDocument;
    const ownerWindow = ownerDocument.defaultView ?? window;

    let selectedTableA: string = 'transaction';
    let selectedTableB: string = 'transactionLine';
    let searchQuery: string = '';

    const wrapper = ownerDocument.createElement('div');
    wrapper.className = 'nsp-erd-panel';
    wrapper.setAttribute('data-testid', 'erd-schema-visualizer-panel');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; font-family: sans-serif; font-size: 13px; color: #1e293b; max-height: 80vh; overflow-y: auto;';

    // Header
    const header = ownerDocument.createElement('div');
    header.style.cssText = 'display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;';
    const heading = ownerDocument.createElement('div');
    heading.style.cssText = 'font-weight: 700; font-size: 15px;';
    replaceWithIconAndText(
      heading,
      'database',
      t('erdVisualizerPanelTitle', 'SuiteQL Schema ERD Visualizer & Query Generator'),
    );
    const subtitle = ownerDocument.createElement('div');
    subtitle.style.cssText = 'font-size: 11px; color: #64748b;';
    subtitle.textContent = t(
      'erdVisualizerPanelSubtitle',
      'Curated table relationships and reviewable JOIN queries',
    );
    header.append(heading, subtitle);
    wrapper.appendChild(header);

    // Search input
    const searchInput = ownerDocument.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = t(
      'erdVisualizerSearchPlaceholder',
      'Search a table or field name...',
    );
    searchInput.setAttribute('data-testid', 'erd-search-input');
    searchInput.style.cssText = 'padding: 6px 10px; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 4px;';
    wrapper.appendChild(searchInput);

    // Main 2-column layout: Left = Table Cards, Right = Query Generator Preview
    const mainLayout = ownerDocument.createElement('div');
    mainLayout.style.cssText = 'display: grid; grid-template-columns: 1.1fr 1fr; gap: 12px;';

    const tablesGrid = ownerDocument.createElement('div');
    tablesGrid.setAttribute('data-testid', 'erd-tables-grid');
    tablesGrid.style.cssText = 'display: flex; flex-direction: column; gap: 8px; max-height: 380px; overflow-y: auto; padding-right: 4px;';
    mainLayout.appendChild(tablesGrid);

    // Right Column: Query Generator & Preview
    const queryBox = ownerDocument.createElement('div');
    queryBox.setAttribute('data-testid', 'erd-query-box');
    queryBox.style.cssText = 'display: flex; flex-direction: column; gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px;';

    const queryHeader = ownerDocument.createElement('div');
    queryHeader.style.cssText = 'font-weight: 600; font-size: 12px; display: flex; justify-content: space-between; align-items: center;';
    const queryTitle = ownerDocument.createElement('span');
    queryTitle.textContent = `⚡ ${t('erdVisualizerGeneratedQuery', 'Generated SuiteQL query')}`;
    queryHeader.appendChild(queryTitle);

    const copyBtn = ownerDocument.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('data-testid', 'erd-copy-query-btn');
    copyBtn.style.cssText = 'padding: 3px 8px; font-size: 11px; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white;';
    copyBtn.textContent = `📋 ${t('erdVisualizerCopyQuery', 'Copy query')}`;
    queryHeader.appendChild(copyBtn);
    queryBox.appendChild(queryHeader);

    const queryTextarea = ownerDocument.createElement('textarea');
    queryTextarea.setAttribute('data-testid', 'erd-query-textarea');
    queryTextarea.readOnly = true;
    queryTextarea.style.cssText = 'width: 100%; height: 280px; font-family: monospace; font-size: 12px; padding: 8px; border: 1px solid #cbd5e1; border-radius: 4px; background: #0f172a; color: #38bdf8; box-sizing: border-box; resize: none;';
    queryBox.appendChild(queryTextarea);

    const openInScratchpadBtn = ownerDocument.createElement('button');
    openInScratchpadBtn.type = 'button';
    openInScratchpadBtn.setAttribute('data-testid', 'erd-open-scratchpad-btn');
    openInScratchpadBtn.style.cssText = 'padding: 6px 10px; font-size: 12px; font-weight: 600; cursor: pointer; border-radius: 4px; border: none; background: #2563eb; color: white;';
    openInScratchpadBtn.textContent = `🚀 ${t('erdVisualizerOpenScratchpad', 'Open in SuiteQL Scratchpad')}`;
    openInScratchpadBtn.onclick = () => {
      void helpers.openFeature('suiteql-scratchpad-readonly', {
        panelInput: { query: queryTextarea.value },
      });
    };
    queryBox.appendChild(openInScratchpadBtn);

    mainLayout.appendChild(queryBox);
    wrapper.appendChild(mainLayout);

    function renderTables() {
      tablesGrid.innerHTML = '';
      const q = searchQuery.toLowerCase().trim();

      const filteredTables = NETSUITE_ERD_TABLES.filter((t) => {
        if (!q) return true;
        if (t.name.toLowerCase().includes(q) || t.label.toLowerCase().includes(q)) return true;
        return t.fields.some((f) => f.name.toLowerCase().includes(q) || (f.description && f.description.toLowerCase().includes(q)));
      });

      filteredTables.forEach((table) => {
        const card = ownerDocument.createElement('button');
        card.type = 'button';
        card.setAttribute('data-testid', `erd-table-card-${table.name}`);
        const isSelectedA = selectedTableA === table.name;
        const isSelectedB = selectedTableB === table.name;
        const borderCol = isSelectedA ? '#2563eb' : isSelectedB ? '#059669' : '#cbd5e1';
        const bgCol = isSelectedA ? '#eff6ff' : isSelectedB ? '#ecfdf5' : '#ffffff';

        card.style.cssText = `border: 2px solid ${borderCol}; background: ${bgCol}; border-radius: 6px; padding: 8px 10px; cursor: pointer; display: flex; flex-direction: column; gap: 4px; transition: border 0.15s; text-align: left; color: inherit;`;

        const badge = isSelectedA ? '🔵 Primary Table' : isSelectedB ? '🟢 JOIN Table' : '';

        card.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <div><strong style="font-size: 13px;">${table.name}</strong> <span style="font-size: 11px; color: #64748b;">(${table.label})</span></div>
            ${badge ? `<span style="font-size: 10px; font-weight: 700; padding: 1px 4px; border-radius: 3px; background: white;">${badge}</span>` : ''}
          </div>
          <div style="font-size: 11px; color: #64748b;">Category: ${table.category} • ${table.fields.length} Fields</div>
          <div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px;">
            ${table.fields
              .slice(0, 5)
              .map(
                (f) => `
              <span style="font-size: 10px; font-family: monospace; background: #f1f5f9; padding: 1px 4px; border-radius: 3px; border: 1px solid #e2e8f0;">
                ${f.isPk ? '🔑 ' : f.fkTarget ? '🔗 ' : ''}${f.name}
              </span>
            `,
              )
              .join('')}
            ${table.fields.length > 5 ? `<span style="font-size: 10px; color: #64748b;">+${table.fields.length - 5} more</span>` : ''}
          </div>
        `;

        card.onclick = () => {
          if (selectedTableA === table.name) {
            // No-op
          } else {
            selectedTableB = selectedTableA;
            selectedTableA = table.name;
          }
          updateQuery();
          renderTables();
        };

        tablesGrid.appendChild(card);
      });
    }

    function updateQuery() {
      queryTextarea.value = generateSuiteQlJoinQuery(selectedTableA, selectedTableB);
      const hasExecutableQuery = /^\s*SELECT\b/i.test(queryTextarea.value);
      copyBtn.disabled = !hasExecutableQuery;
      openInScratchpadBtn.disabled = !hasExecutableQuery;
    }

    searchInput.oninput = () => {
      searchQuery = searchInput.value;
      renderTables();
    };

    copyBtn.onclick = async () => {
      if (ownerWindow.navigator.clipboard?.writeText) {
        await ownerWindow.navigator.clipboard.writeText(queryTextarea.value);
        copyBtn.textContent = `✓ ${t('erdVisualizerCopied', 'Copied')}`;
        ownerWindow.setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = `📋 ${t('erdVisualizerCopyQuery', 'Copy query')}`;
          }
        }, 2000);
        helpers.setStatus({
          text: t('erdVisualizerQueryCopied', 'SuiteQL query copied to the clipboard.'),
          tone: 'success',
        });
      }
    };

    renderTables();
    updateQuery();

    container.appendChild(wrapper);
  },
};

export default entry;
