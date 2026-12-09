import { describe, expect, it } from 'vitest';
import type {
  FeatureRiskLevel,
  ManagedOptionalPermission,
} from '../src/core/feature-contract';
import {
  createFeatureActivationPolicy,
  FEATURE_ACTIVATION_POLICY_ERROR_CODES,
  FeatureActivationPolicyError,
  planFeatureActivation,
  type FeatureActivationDefinition,
  type FeatureActivationPolicyErrorCode,
} from '../src/core/feature-activation-policy';

function feature(
  id: string,
  riskLevel: FeatureRiskLevel = 'read',
  requiredFeatureIds: readonly string[] = [],
  optionalPermissions: readonly ManagedOptionalPermission[] = [],
): FeatureActivationDefinition {
  return { id, optionalPermissions, requiredFeatureIds, riskLevel };
}

function expectPolicyError(
  action: () => unknown,
  code: FeatureActivationPolicyErrorCode,
): FeatureActivationPolicyError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FeatureActivationPolicyError);
    expect((error as FeatureActivationPolicyError).code).toBe(code);
    return error as FeatureActivationPolicyError;
  }
  throw new Error(`Expected feature activation policy error "${code}".`);
}

describe('feature activation policy', () => {
  const dependencyChain = [
    feature('command-center', 'write'),
    feature('record-tools', 'read', ['command-center']),
    feature('record-editor', 'export', ['record-tools']),
    feature('unrelated', 'debug'),
  ] as const;

  it('closes transitive dependencies and orders them before consumers', () => {
    const plan = planFeatureActivation(dependencyChain, {}, {
      mode: 'merge',
      enableFeatureIds: ['record-editor'],
    });

    expect(plan.enableFeatureIds).toEqual([
      'command-center',
      'record-tools',
      'record-editor',
    ]);
    expect(plan.enabledFeatureIds).toEqual([
      'command-center',
      'record-tools',
      'record-editor',
    ]);
    expect(plan.nextState).toEqual({
      'command-center': true,
      'record-tools': true,
      'record-editor': true,
      unrelated: false,
    });
  });

  it('supports merge and replace semantics without changing unrelated merge state', () => {
    const current = {
      'command-center': false,
      'record-tools': false,
      'record-editor': false,
      unrelated: true,
    };

    const merged = planFeatureActivation(dependencyChain, current, {
      mode: 'merge',
      enableFeatureIds: ['record-editor'],
    });
    expect(merged.nextState.unrelated).toBe(true);
    expect(merged.disableFeatureIds).toEqual([]);

    const replaced = planFeatureActivation(dependencyChain, current, {
      mode: 'replace',
      enableFeatureIds: ['record-editor'],
    });
    expect(replaced.nextState.unrelated).toBe(false);
    expect(replaced.disableFeatureIds).toEqual(['unrelated']);
  });

  it('orders bulk deactivation from consumers back to prerequisites', () => {
    const plan = planFeatureActivation(
      dependencyChain,
      {
        'command-center': true,
        'record-tools': true,
        'record-editor': true,
      },
      {
        mode: 'merge',
        disableFeatureIds: ['command-center', 'record-tools', 'record-editor'],
      },
    );

    expect(plan.disableFeatureIds).toEqual([
      'record-editor',
      'record-tools',
      'command-center',
    ]);
    expect(plan.enabledFeatureIds).toEqual([]);
  });

  it('returns pending consent only for privileged off-to-on transitions', () => {
    const definitions = [
      feature('read', 'read'),
      feature('export', 'export'),
      feature('write', 'write'),
      feature('destructive', 'destructive'),
      feature('debug', 'debug'),
      feature('session', 'session'),
    ];
    const policy = createFeatureActivationPolicy(definitions);
    const firstPlan = policy.plan({ write: true }, {
      mode: 'merge',
      enableFeatureIds: definitions.map(({ id }) => id),
    });

    expect(firstPlan.pendingConsentFeatureIds).toEqual([
      'destructive',
      'debug',
      'session',
    ]);

    const secondPlan = policy.plan(firstPlan.nextState, {
      mode: 'merge',
      enableFeatureIds: definitions.map(({ id }) => id),
    });
    expect(secondPlan.pendingConsentFeatureIds).toEqual([]);
  });

  it('rejects unknown request IDs and unknown declared dependencies', () => {
    const requestError = expectPolicyError(
      () => planFeatureActivation([feature('known')], {}, {
        mode: 'merge',
        enableFeatureIds: ['missing'],
      }),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.UNKNOWN_FEATURE,
    );
    expect(requestError.featureId).toBe('missing');

    const dependencyError = expectPolicyError(
      () => createFeatureActivationPolicy([
        feature('consumer', 'read', ['missing']),
      ]),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.UNKNOWN_DEPENDENCY,
    );
    expect(dependencyError.featureId).toBe('consumer');
    expect(dependencyError.dependencyId).toBe('missing');
  });

  it('rejects manifest IDs that cannot be represented by the wire schema', () => {
    for (const featureId of [
      'Uppercase',
      'has space',
      'has_underscore',
      '-leading-hyphen',
      'x'.repeat(129),
    ]) {
      const error = expectPolicyError(
        () => createFeatureActivationPolicy([feature(featureId)]),
        FEATURE_ACTIVATION_POLICY_ERROR_CODES.INVALID_FEATURE_ID,
      );
      expect(error.featureId).toBe(featureId);
    }
  });
  it('rejects duplicate definitions, dependencies, and request entries', () => {
    expectPolicyError(
      () => createFeatureActivationPolicy([feature('same'), feature('same')]),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_FEATURE_ID,
    );
    expectPolicyError(
      () => createFeatureActivationPolicy([
        feature('dependency'),
        feature('consumer', 'read', ['dependency', 'dependency']),
      ]),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_DEPENDENCY,
    );
    expectPolicyError(
      () => planFeatureActivation([feature('same')], {}, {
        mode: 'merge',
        enableFeatureIds: ['same', 'same'],
      }),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.DUPLICATE_REQUEST_FEATURE_ID,
    );
  });

  it('reports dependency cycles with their closed path', () => {
    const error = expectPolicyError(
      () => createFeatureActivationPolicy([
        feature('alpha', 'read', ['beta']),
        feature('beta', 'read', ['gamma']),
        feature('gamma', 'read', ['alpha']),
      ]),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.DEPENDENCY_CYCLE,
    );

    expect(error.path).toEqual(['alpha', 'beta', 'gamma', 'alpha']);
    expect(error.message).toContain('alpha -> beta -> gamma -> alpha');
  });

  it('rejects directly and transitively contradictory requests', () => {
    const directError = expectPolicyError(
      () => planFeatureActivation(dependencyChain, {}, {
        mode: 'merge',
        enableFeatureIds: ['record-editor'],
        disableFeatureIds: ['record-editor'],
      }),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.CONTRADICTORY_REQUEST,
    );
    expect(directError.path).toEqual(['record-editor']);

    const transitiveError = expectPolicyError(
      () => planFeatureActivation(dependencyChain, {}, {
        mode: 'merge',
        enableFeatureIds: ['unrelated', 'record-editor'],
        disableFeatureIds: ['command-center'],
      }),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.CONTRADICTORY_REQUEST,
    );
    expect(transitiveError.path).toEqual([
      'record-editor',
      'record-tools',
      'command-center',
    ]);
    expect(transitiveError.message).toContain('required by "record-editor"');
  });

  it('blocks disabling a prerequisite while any transitive dependent remains enabled', () => {
    const error = expectPolicyError(
      () => planFeatureActivation(
        dependencyChain,
        {
          'command-center': true,
          'record-tools': true,
          'record-editor': true,
        },
        {
          mode: 'merge',
          disableFeatureIds: ['command-center'],
        },
      ),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.REQUIRED_FEATURE_IN_USE,
    );

    expect(error.featureId).toBe('command-center');
    expect(error.featureIds).toEqual(['record-tools', 'record-editor']);
    expect(error.path).toEqual(['command-center', 'record-tools']);
  });

  it('tolerates an unrelated inconsistent historical state but guards its chain when touched', () => {
    const inconsistentHistory = {
      'command-center': false,
      'record-tools': false,
      'record-editor': true,
      unrelated: false,
      'retired-legacy-id': true,
    };

    const unrelatedPlan = planFeatureActivation(dependencyChain, inconsistentHistory, {
      mode: 'merge',
      enableFeatureIds: ['unrelated'],
    });
    expect(unrelatedPlan.nextState).toEqual({
      'command-center': false,
      'record-tools': false,
      'record-editor': true,
      unrelated: true,
    });

    const relatedError = expectPolicyError(
      () => planFeatureActivation(dependencyChain, inconsistentHistory, {
        mode: 'merge',
        disableFeatureIds: ['command-center'],
      }),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.REQUIRED_FEATURE_IN_USE,
    );
    expect(relatedError.featureIds).toEqual(['record-editor']);
  });

  it('plans bulk requests atomically without mutating caller-owned inputs', () => {
    const definitions = Object.freeze([
      Object.freeze(feature('first')),
      Object.freeze(feature('second')),
    ]);
    const current = Object.freeze({ first: true, second: false });
    const request = Object.freeze({
      mode: 'merge' as const,
      enableFeatureIds: Object.freeze(['second', 'missing']),
    });

    expectPolicyError(
      () => planFeatureActivation(definitions, current, request),
      FEATURE_ACTIVATION_POLICY_ERROR_CODES.UNKNOWN_FEATURE,
    );
    expect(current).toEqual({ first: true, second: false });
    expect(request.enableFeatureIds).toEqual(['second', 'missing']);
  });
  it('collects optional permissions in stable dependency order and deduplicates them', () => {
    const definitions = [
      feature('context-owner', 'read', [], ['contextMenus', 'contextMenus']),
      feature('groups-owner', 'read', [], ['tabGroups', 'contextMenus']),
      feature('consumer', 'read', ['context-owner', 'groups-owner']),
    ];

    const firstPlan = planFeatureActivation(definitions, {}, {
      mode: 'merge',
      enableFeatureIds: ['consumer'],
    });
    expect(firstPlan.enableOptionalPermissions).toEqual(['contextMenus', 'tabGroups']);
    expect(firstPlan.enabledOptionalPermissions).toEqual(['contextMenus', 'tabGroups']);

    const secondPlan = planFeatureActivation(definitions, {
      'context-owner': true,
    }, {
      mode: 'merge',
      enableFeatureIds: ['groups-owner'],
    });
    expect(secondPlan.enableOptionalPermissions).toEqual(['tabGroups', 'contextMenus']);
    expect(secondPlan.enabledOptionalPermissions).toEqual(['contextMenus', 'tabGroups']);
  });

  it('collects both optional permission and activation consent for the same feature', () => {
    for (const riskLevel of ['write', 'destructive', 'debug', 'session'] as const) {
      const plan = createFeatureActivationPolicy([
        feature(`optional-${riskLevel}`, riskLevel, [], ['contextMenus']),
      ]).plan({}, { mode: 'merge', enableFeatureIds: [`optional-${riskLevel}`] });
      expect(plan.pendingConsentFeatureIds).toEqual([`optional-${riskLevel}`]);
      expect(plan.enableOptionalPermissions).toEqual(['contextMenus']);
    }
  });
});
