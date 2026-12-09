import type { FeatureGroupKey, RegisteredFeatureDefinition } from '../core/feature-contract';
import type { UiLanguage } from '../core/storage/ui-language-preference-schema';
import { featureGroupLabel } from './feature-labels';
import { t } from './i18n';

type NamedFeature = Pick<RegisteredFeatureDefinition, 'id' | 'nameKey'>;
type GroupedFeature = NamedFeature & Pick<RegisteredFeatureDefinition, 'groupKey'>;

function compareStableIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Presentation order only: never mutate the activation/dependency catalogue. */
export function sortOptionsFeatures<T extends NamedFeature>(
  features: readonly T[],
  language: UiLanguage,
): T[] {
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  // Translate each label once. Identical names retain deterministic identity order.
  return features.map((feature) => ({ feature, label: t(feature.nameKey, feature.id) }))
    .sort((left, right) => collator.compare(left.label, right.label)
      || compareStableIds(left.feature.id, right.feature.id))
    .map(({ feature }) => feature);
}

/** Every manifest group occurs once; compatibility and risk remain separate facets. */
export function groupOptionsFeatures<T extends GroupedFeature>(
  features: readonly T[],
  language: UiLanguage,
): { groupKey: FeatureGroupKey; features: T[] }[] {
  const groups = new Map<FeatureGroupKey, T[]>();
  for (const feature of sortOptionsFeatures(features, language)) {
    const members = groups.get(feature.groupKey) ?? [];
    members.push(feature);
    groups.set(feature.groupKey, members);
  }
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  return [...groups].map(([groupKey, members]) => ({ groupKey, features: members }))
    .sort((left, right) => {
      if (left.groupKey === right.groupKey) return 0;
      if (left.groupKey === 'core-surfaces') return -1;
      if (right.groupKey === 'core-surfaces') return 1;
      return collator.compare(featureGroupLabel(left.groupKey), featureGroupLabel(right.groupKey))
        || compareStableIds(left.groupKey, right.groupKey);
    });
}

