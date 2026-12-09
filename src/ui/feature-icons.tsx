import React, { useSyncExternalStore } from 'react';
import type { FeatureIconKey } from '../core/feature-contract';
import { getIconDefinition, type IconName, type IconNode } from '../core/icons/icon-registry';
import { getNativeIcon, getNativeIconRevision, subscribeToNativeIcons } from '../core/icons/native-icon-catalog';

function renderNodes(nodes: readonly IconNode[]): React.ReactNode[] {
  return nodes.map(([tag, attrs, content], index) => React.createElement(tag, { ...attrs, key: `${tag}-${index}` }, content));
}
export function RaccoDeckIcon({ name, size = 18, label }: { name: IconName; size?: number; label?: string }) {
  useSyncExternalStore(subscribeToNativeIcons, getNativeIconRevision, () => 0);
  const definition = getIconDefinition(name);
  return <svg aria-hidden={label ? undefined : true} aria-label={label} data-nsp-icon={name} fill={definition.mode === 'fill' ? 'currentColor' : 'none'} focusable="false" height={size} role={label ? 'img' : undefined} stroke={definition.mode === 'stroke' ? 'currentColor' : undefined} strokeLinecap="round" strokeLinejoin="round" strokeWidth={definition.mode === 'stroke' ? 1.8 : undefined} viewBox={definition.viewBox} width={size}>{renderNodes(getNativeIcon(definition.nativeId) ?? definition.fallback)}</svg>;
}
export function FeatureIcon({ iconKey, size = 18 }: { iconKey: FeatureIconKey; size?: number }) { return <RaccoDeckIcon name={iconKey} size={size} />; }
