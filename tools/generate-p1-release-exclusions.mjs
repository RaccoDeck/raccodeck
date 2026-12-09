#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createP1ReleaseExclusions,
  readP1ArtifactCoverage,
} from './p1-release-exclusions.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const provenancePath = path.join(root, 'docs', 'uat', 'p1-artifact-provenance.json');
const outputPath = path.join(root, 'docs', 'uat', 'p1-release-exclusions.json');

const provenance = JSON.parse(readFileSync(provenancePath, 'utf8'));
const coverage = readP1ArtifactCoverage(root, provenance);
const document = createP1ReleaseExclusions(coverage, provenance);

mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
console.log(`Generated ${path.relative(root, outputPath)}`);
console.log(`Excluded features: ${document.summary.excludedFeatureCount}`);
console.log(`Excluded UI modes: ${document.summary.excludedUiModeCount}`);
