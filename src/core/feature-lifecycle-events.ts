export interface FeatureDeactivationEvent {
  featureId: string;
}

type FeatureDeactivationListener = (
  event: FeatureDeactivationEvent,
) => void;

const featureDeactivationListeners =
  new Set<FeatureDeactivationListener>();

export function notifyFeatureDeactivated(featureId: string): void {
  const event = Object.freeze({ featureId });
  for (const listener of [...featureDeactivationListeners]) {
    try {
      listener(event);
    } catch (error) {
      console.error(
        `[feature-lifecycle] deactivation listener failed for ${featureId}`,
        error,
      );
    }
  }
}

export function subscribeToFeatureDeactivation(
  listener: FeatureDeactivationListener,
): () => void {
  featureDeactivationListeners.add(listener);
  return () => {
    featureDeactivationListeners.delete(listener);
  };
}
