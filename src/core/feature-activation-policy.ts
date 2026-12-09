import type {
  FeatureRiskLevel,
  ManagedOptionalPermission,
  RegisteredFeatureDefinition,
} from './feature-contract';
import { isValidFeatureStorageId } from './storage/feature-storage-validation';

export type FeatureActivationDefinition = Pick<
  RegisteredFeatureDefinition,
  'id' | 'optionalPermissions' | 'requiredFeatureIds' | 'riskLevel'
> & Partial<Pick<RegisteredFeatureDefinition, 'browserSupport' | 'defaultEnabled'>>;

export type FeatureActivationMode = 'merge' | 'replace';

export type FeatureActivationState = Readonly<Record<string, boolean | undefined>>;

export interface FeatureActivationRequest {
  mode: FeatureActivationMode;
  enableFeatureIds?: readonly string[];
  disableFeatureIds?: readonly string[];
}

export interface FeatureActivationPlan {
  mode: FeatureActivationMode;
  /**
   * Complete state for every definition known to this policy. Unknown legacy
   * keys are deliberately omitted so callers can preserve them independently.
   */
  nextState: Readonly<Record<string, boolean>>;
  /**
   * Off-to-on transitions, ordered with every dependency before its consumers.
   */
  enableFeatureIds: readonly string[];
  /**
   * On-to-off transitions, ordered with consumers before their dependencies.
   */
  disableFeatureIds: readonly string[];
  /**
   * All features enabled in the planned state, in dependency-first order.
   */
  enabledFeatureIds: readonly string[];
  /**
   * Newly enabled privileged features that require one activation consent.
   */
  pendingConsentFeatureIds: readonly string[];
  /**
   * Optional browser permissions needed by this plan's off-to-on transitions.
   */
  enableOptionalPermissions: readonly ManagedOptionalPermission[];
  /**
   * Optional browser permissions needed by every feature enabled in the plan.
   */
  enabledOptionalPermissions: readonly ManagedOptionalPermission[];
}

export const FEATURE_ACTIVATION_POLICY_ERROR_CODES = {
  INVALID_FEATURE_ID: 'INVALID_FEATURE_ID',
  DUPLICATE_FEATURE_ID: 'DUPLICATE_FEATURE_ID',
  DUPLICATE_DEPENDENCY: 'DUPLICATE_DEPENDENCY',
  UNKNOWN_DEPENDENCY: 'UNKNOWN_DEPENDENCY',
  DEPENDENCY_CYCLE: 'DEPENDENCY_CYCLE',
  UNKNOWN_FEATURE: 'UNKNOWN_FEATURE',
  DUPLICATE_REQUEST_FEATURE_ID: 'DUPLICATE_REQUEST_FEATURE_ID',
  CONTRADICTORY_REQUEST: 'CONTRADICTORY_REQUEST',
  REQUIRED_FEATURE_IN_USE: 'REQUIRED_FEATURE_IN_USE',
  OPTIONAL_PERMISSION_RISK_CONFLICT: 'OPTIONAL_PERMISSION_RISK_CONFLICT',
} as const;

export type FeatureActivationPolicyErrorCode =
  typeof FEATURE_ACTIVATION_POLICY_ERROR_CODES[keyof typeof FEATURE_ACTIVATION_POLICY_ERROR_CODES];

export interface FeatureActivationPolicyErrorDetails {
  featureId?: string;
  dependencyId?: string;
  featureIds?: readonly string[];
  optionalPermissions?: readonly ManagedOptionalPermission[];
  path?: readonly string[];
}

export class FeatureActivationPolicyError extends Error {
  readonly code: FeatureActivationPolicyErrorCode;
  readonly featureId?: string;
  readonly dependencyId?: string;
  readonly featureIds: readonly string[];
  readonly optionalPermissions: readonly ManagedOptionalPermission[];
  readonly path: readonly string[];

  constructor(
    code: FeatureActivationPolicyErrorCode,
    message: string,
    details: FeatureActivationPolicyErrorDetails = {},
  ) {
    super(message);
    this.name = 'FeatureActivationPolicyError';
    this.code = code;
    this.featureId = details.featureId;
    this.dependencyId = details.dependencyId;
    this.featureIds = Object.freeze([...(details.featureIds ?? [])]);
    this.optionalPermissions = Object.freeze([...(details.optionalPermissions ?? [])]);
    this.path = Object.freeze([...(details.path ?? [])]);
  }
}

export interface FeatureActivationPolicy {
  readonly featureIds: readonly string[];
  plan(
    currentState: FeatureActivationState,
    request: FeatureActivationRequest,
  ): FeatureActivationPlan;
}

interface ActivationGraph {
  definitions: ReadonlyMap<string, FeatureActivationDefinition>;
  dependencies: ReadonlyMap<string, readonly string[]>;
  dependents: ReadonlyMap<string, readonly string[]>;
  topologicalOrder: readonly string[];
}

const CONSENT_RISK_LEVELS: ReadonlySet<FeatureRiskLevel> = new Set([
  'write',
  'destructive',
  'debug',
  'session',
]);

function assertValidFeatureId(id: string): void {
  if (isValidFeatureStorageId(id)) return;

  throw new FeatureActivationPolicyError(
    FEATURE_ACTIVATION_POLICY_ERROR_CODES.INVALID_FEATURE_ID,
    `Feature ID "${id}" must match the canonical storage ID format.`,
    { featureId: id },
  );
}

function createGraph(
  inputDefinitions: readonly FeatureActivationDefinition[],
): ActivationGraph {
  const definitions = new Map<string, FeatureActivationDefinition>();

  for (const definition of inputDefinitions) {
    assertValidFeatureId(definition.id);
    if (definitions.has(definition.id)) {
      throw new FeatureActivationPolicyError(
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_FEATURE_ID,
        `Feature "${definition.id}" is declared more than once.`,
        { featureId: definition.id },
      );
    }
    // Risk acknowledgement and optional browser grants are independent
    // requirements, including when the same feature owns both.
    definitions.set(definition.id, definition);
  }

  const dependencies = new Map<string, readonly string[]>();
  const mutableDependents = new Map<string, string[]>();
  for (const featureId of definitions.keys()) {
    mutableDependents.set(featureId, []);
  }

  for (const definition of definitions.values()) {
    const requiredFeatureIds = [...(definition.requiredFeatureIds ?? [])];
    const seenDependencies = new Set<string>();

    for (const dependencyId of requiredFeatureIds) {
      assertValidFeatureId(dependencyId);
      if (seenDependencies.has(dependencyId)) {
        throw new FeatureActivationPolicyError(
          FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_DEPENDENCY,
          `Feature "${definition.id}" declares dependency "${dependencyId}" more than once.`,
          {
            dependencyId,
            featureId: definition.id,
          },
        );
      }
      seenDependencies.add(dependencyId);

      if (!definitions.has(dependencyId)) {
        throw new FeatureActivationPolicyError(
          FEATURE_ACTIVATION_POLICY_ERROR_CODES.UNKNOWN_DEPENDENCY,
          `Feature "${definition.id}" depends on unknown feature "${dependencyId}".`,
          {
            dependencyId,
            featureId: definition.id,
          },
        );
      }
      mutableDependents.get(dependencyId)!.push(definition.id);
    }

    dependencies.set(definition.id, Object.freeze(requiredFeatureIds));
  }

  const topologicalOrder: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const visit = (featureId: string): void => {
    if (visited.has(featureId)) return;
    if (visiting.has(featureId)) {
      const cycleStart = stack.indexOf(featureId);
      const path = [...stack.slice(cycleStart), featureId];
      throw new FeatureActivationPolicyError(
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.DEPENDENCY_CYCLE,
        `Feature dependency cycle detected: ${path.join(' -> ')}.`,
        {
          featureId,
          featureIds: path.slice(0, -1),
          path,
        },
      );
    }

    visiting.add(featureId);
    stack.push(featureId);
    for (const dependencyId of dependencies.get(featureId) ?? []) {
      visit(dependencyId);
    }
    stack.pop();
    visiting.delete(featureId);
    visited.add(featureId);
    topologicalOrder.push(featureId);
  };

  for (const featureId of definitions.keys()) {
    visit(featureId);
  }

  const dependents = new Map<string, readonly string[]>();
  for (const [featureId, featureDependents] of mutableDependents) {
    dependents.set(featureId, Object.freeze([...featureDependents]));
  }

  return {
    definitions,
    dependencies,
    dependents,
    topologicalOrder: Object.freeze(topologicalOrder),
  };
}

function collectOptionalPermissions(
  graph: ActivationGraph,
  featureIds: readonly string[],
): readonly ManagedOptionalPermission[] {
  const permissions: ManagedOptionalPermission[] = [];
  const seen = new Set<ManagedOptionalPermission>();

  for (const featureId of featureIds) {
    for (const permission of graph.definitions.get(featureId)?.optionalPermissions ?? []) {
      if (seen.has(permission)) continue;
      seen.add(permission);
      permissions.push(permission);
    }
  }

  return Object.freeze(permissions);
}

function validateRequestedIds(
  graph: ActivationGraph,
  ids: readonly string[],
): ReadonlySet<string> {
  const validated = new Set<string>();

  for (const featureId of ids) {
    if (!graph.definitions.has(featureId)) {
      throw new FeatureActivationPolicyError(
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.UNKNOWN_FEATURE,
        `Activation request references unknown feature "${featureId}".`,
        { featureId },
      );
    }
    if (validated.has(featureId)) {
      throw new FeatureActivationPolicyError(
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_REQUEST_FEATURE_ID,
        `Activation request contains feature "${featureId}" more than once.`,
        { featureId },
      );
    }
    validated.add(featureId);
  }

  return validated;
}

function collectRequiredClosure(
  graph: ActivationGraph,
  requestedFeatureIds: readonly string[],
  explicitlyDisabled: ReadonlySet<string>,
): ReadonlySet<string> {
  const closure = new Set<string>();

  const visit = (featureId: string, path: readonly string[]): void => {
    const nextPath = [...path, featureId];
    if (explicitlyDisabled.has(featureId)) {
      throw new FeatureActivationPolicyError(
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.CONTRADICTORY_REQUEST,
        `Feature "${featureId}" is both disabled and required by "${nextPath[0] ?? featureId}".`,
        {
          featureId,
          featureIds: nextPath,
          path: nextPath,
        },
      );
    }
    if (closure.has(featureId)) return;

    for (const dependencyId of graph.dependencies.get(featureId) ?? []) {
      visit(dependencyId, nextPath);
    }
    closure.add(featureId);
  };

  for (const featureId of requestedFeatureIds) {
    visit(featureId, []);
  }

  return closure;
}

function collectEnabledDependents(
  graph: ActivationGraph,
  featureId: string,
  nextState: ReadonlyMap<string, boolean>,
): readonly string[] {
  const visited = new Set<string>();
  const enabledDependents = new Set<string>();
  const visit = (currentId: string): void => {
    for (const dependentId of graph.dependents.get(currentId) ?? []) {
      if (visited.has(dependentId)) continue;
      visited.add(dependentId);
      if (nextState.get(dependentId) === true) {
        enabledDependents.add(dependentId);
      }
      visit(dependentId);
    }
  };
  visit(featureId);

  return graph.topologicalOrder.filter((candidateId) => enabledDependents.has(candidateId));
}

function findEnabledDependentPath(
  graph: ActivationGraph,
  featureId: string,
  nextState: ReadonlyMap<string, boolean>,
): readonly string[] {
  const queue: Array<readonly string[]> = [[featureId]];
  const visited = new Set<string>([featureId]);

  while (queue.length > 0) {
    const path = queue.shift()!;
    const currentId = path[path.length - 1]!;
    for (const dependentId of graph.dependents.get(currentId) ?? []) {
      if (visited.has(dependentId)) continue;
      const nextPath = [...path, dependentId];
      if (nextState.get(dependentId) === true) return nextPath;
      visited.add(dependentId);
      queue.push(nextPath);
    }
  }

  return [];
}

function createPlan(
  graph: ActivationGraph,
  currentState: FeatureActivationState,
  request: FeatureActivationRequest,
): FeatureActivationPlan {
  const requestedEnableIds = [...(request.enableFeatureIds ?? [])];
  const requestedDisableIds = [...(request.disableFeatureIds ?? [])];
  const explicitlyEnabled = validateRequestedIds(graph, requestedEnableIds);
  const explicitlyDisabled = validateRequestedIds(graph, requestedDisableIds);

  for (const featureId of explicitlyEnabled) {
    if (!explicitlyDisabled.has(featureId)) continue;
    throw new FeatureActivationPolicyError(
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.CONTRADICTORY_REQUEST,
      `Feature "${featureId}" cannot be enabled and disabled in the same request.`,
      {
        featureId,
        featureIds: [featureId],
        path: [featureId],
      },
    );
  }

  const requiredClosure = collectRequiredClosure(
    graph,
    requestedEnableIds,
    explicitlyDisabled,
  );
  const current = new Map<string, boolean>();
  const next = new Map<string, boolean>();

  for (const featureId of graph.topologicalOrder) {
    const enabled = currentState[featureId] === true;
    current.set(featureId, enabled);
    next.set(featureId, request.mode === 'merge' ? enabled : false);
  }
  for (const featureId of explicitlyDisabled) {
    next.set(featureId, false);
  }
  for (const featureId of requiredClosure) {
    next.set(featureId, true);
  }

  for (const featureId of explicitlyDisabled) {
    const enabledDependents = collectEnabledDependents(graph, featureId, next);
    if (enabledDependents.length === 0) continue;

    const path = findEnabledDependentPath(graph, featureId, next);
    throw new FeatureActivationPolicyError(
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.REQUIRED_FEATURE_IN_USE,
      `Feature "${featureId}" is still required by enabled feature(s): ${enabledDependents.join(', ')}.`,
      {
        featureId,
        featureIds: enabledDependents,
        path,
      },
    );
  }

  const enableFeatureIds = graph.topologicalOrder.filter(
    (featureId) => current.get(featureId) !== true && next.get(featureId) === true,
  );
  const disableFeatureIds = [...graph.topologicalOrder].reverse().filter(
    (featureId) => current.get(featureId) === true && next.get(featureId) !== true,
  );
  const enabledFeatureIds = graph.topologicalOrder.filter(
    (featureId) => next.get(featureId) === true,
  );
  const pendingConsentFeatureIds = enableFeatureIds.filter((featureId) => {
    const riskLevel = graph.definitions.get(featureId)!.riskLevel;
    return CONSENT_RISK_LEVELS.has(riskLevel);
  });
  const enableOptionalPermissions = collectOptionalPermissions(graph, enableFeatureIds);
  const enabledOptionalPermissions = collectOptionalPermissions(graph, enabledFeatureIds);
  const nextState: Record<string, boolean> = {};
  for (const featureId of graph.topologicalOrder) {
    nextState[featureId] = next.get(featureId) === true;
  }

  return Object.freeze({
    mode: request.mode,
    nextState: Object.freeze(nextState),
    enableFeatureIds: Object.freeze(enableFeatureIds),
    disableFeatureIds: Object.freeze(disableFeatureIds),
    enabledFeatureIds: Object.freeze(enabledFeatureIds),
    enabledOptionalPermissions,
    enableOptionalPermissions,
    pendingConsentFeatureIds: Object.freeze(pendingConsentFeatureIds),
  });
}

export function createFeatureActivationPolicy(
  definitions: readonly FeatureActivationDefinition[],
): FeatureActivationPolicy {
  const graph = createGraph(definitions);

  return Object.freeze({
    featureIds: graph.topologicalOrder,
    plan(
      currentState: FeatureActivationState,
      request: FeatureActivationRequest,
    ): FeatureActivationPlan {
      return createPlan(graph, currentState, request);
    },
  });
}

export function planFeatureActivation(
  definitions: readonly FeatureActivationDefinition[],
  currentState: FeatureActivationState,
  request: FeatureActivationRequest,
): FeatureActivationPlan {
  return createFeatureActivationPolicy(definitions).plan(currentState, request);
}

/** Opt-in restoration validation; legacy planning semantics remain unchanged. */
export function validateFeaturePresetCandidate(
  policy: FeatureActivationPolicy,
  currentEffective: FeatureActivationState,
  candidateEffective: FeatureActivationState,
): FeatureActivationPlan {
  return policy.plan(currentEffective, {
    mode: 'merge',
    enableFeatureIds: policy.featureIds.filter(id => candidateEffective[id] === true),
    disableFeatureIds: policy.featureIds.filter(id => candidateEffective[id] !== true),
  });
}
