import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Coffee,
  Download,
  ExternalLink,
  GitBranch,
  HeartHandshake,
  Layers,
  Scale,
  ShieldCheck,
  Sparkles,
} from '../icons';
import { browser } from 'wxt/browser';
import { featureGroupLabels } from '../../core/feature-guides';
import { featureRegistry } from '../../core/feature-registry';
import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { SOURCE_CREDIT_PROFILES } from '../../core/source-credit-profiles';
import {
  getSafeSourceCreditLinks,
  resolveSourceCredit,
  sourceTypeLabel,
  verificationLabel,
  type SourceCredit,
} from '../../core/source-credits';
import type { FundingLink, RegisteredFeatureDefinition } from '../../core/feature-contract';
import { FeatureIcon } from '../feature-icons';
import { t, translate, type MessageKey } from '../i18n';
import { useLocale } from '../locale-react';
import { RedwoodBadge, RedwoodButton, RedwoodField, RedwoodStatus } from './RedwoodPrimitives';

const PROJECT_REPOSITORY_URL = 'https://github.com/RaccoDeck/raccodeck';
const PROJECT_LICENSE_URL = `${PROJECT_REPOSITORY_URL}/blob/main/LICENSE`;
const PROJECT_BETA_URL = `${PROJECT_REPOSITORY_URL}/blob/main/docs/PARTICIPATE.md#test-the-beta`;
const PROJECT_COMPARE_URL = `${PROJECT_REPOSITORY_URL}/compare`;
const PROJECT_CONTRIBUTING_URL = `${PROJECT_REPOSITORY_URL}/blob/main/CONTRIBUTING.md`;
const PROJECT_ISSUES_URL = `${PROJECT_REPOSITORY_URL}/issues`;
const NETSUITE_UTILS = resolveSourceCredit('netsuite-utils');

const SHOWCASE_SLIDES = [
  { id: 'mission', label: 'Mission' },
  { id: 'trust', label: 'Trust' },
  { id: 'modules', label: 'Modules' },
  { id: 'components', label: 'UI kit' },
  { id: 'sources', label: 'Credits' },
  { id: 'downloads', label: 'Ecosystem' },
  { id: 'authors', label: 'Authors' },
] as const;

type SlideScrollPlacement = 'start' | 'end';

type ShowcaseTile = {
  credit: SourceCredit;
  downloadUrl?: string;
  links: ReturnType<typeof getSafeSourceCreditLinks>;
};

export function buildShowcaseSourceTiles(profiles = SOURCE_CREDIT_PROFILES): ShowcaseTile[] {
  return profiles
    .map((profile) => resolveSourceCredit(profile.id))
    .map((credit) => ({
      credit,
      downloadUrl: credit.chromeWebStoreUrl ?? credit.homepage ?? credit.evidenceUrl,
      links: getSafeSourceCreditLinks(credit),
    }))
    .sort((a, b) => {
      if (a.credit.sourceType !== b.credit.sourceType) {
        return a.credit.sourceType === 'chrome-extension' ? -1 : 1;
      }
      return a.credit.name.localeCompare(b.credit.name);
    });
}

export function getDownloadableExtensionTiles(tiles: readonly ShowcaseTile[]): ShowcaseTile[] {
  return tiles.filter((tile) => tile.credit.sourceType === 'chrome-extension');
}

interface ShowcasePageProps {
  documentMode?: boolean;
  imageUrl?: (path: string) => string;
}

export function ShowcasePage({ documentMode = false, imageUrl = assetUrl }: ShowcasePageProps = {}) {
  useLocale();
  const [beforeUtilsLink, afterUtilsLink] = translate('showcaseGeorgeCredit').split('{extension}');
  const [activeSlide, setActiveSlide] = useState(0);
  const [galleryQuery, setGalleryQuery] = useState('');
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const dragOffsetRef = useRef(0);
  const slideRefs = useRef<Array<HTMLElement | null>>([]);
  const wheelLockRef = useRef(0);
  const sourceTiles = useMemo(() => buildShowcaseSourceTiles(), []);
  const extensionTiles = useMemo(() => getDownloadableExtensionTiles(sourceTiles), [sourceTiles]);
  const recommendedFeatures = useMemo(
    () => featureRegistry.filter((feature) => feature.recommended).slice(0, 12),
    [],
  );
  const metrics = useMemo(
    () => [
      { label: 'Modules', value: featureRegistry.length },
      { label: 'Launcher tools', value: featureRegistry.filter((feature) => feature.surface === 'launcher').length },
      { label: 'Inspiration profiles', value: sourceTiles.length },
      { label: 'Open license', value: 'MIT' },
    ],
    [sourceTiles.length],
  );
  const slideCount = SHOWCASE_SLIDES.length;
  const currentSlide = SHOWCASE_SLIDES[activeSlide];
  const setSlideRef = (index: number) => (node: HTMLElement | null) => {
    slideRefs.current[index] = node;
  };
  const goToSlide = useCallback((index: number, scrollPlacement: SlideScrollPlacement = 'start') => {
    const nextIndex = (index + slideCount) % slideCount;
    setActiveSlide(nextIndex);
    window.setTimeout(() => {
      const nextSlide = slideRefs.current[nextIndex];
      if (!nextSlide) {
        return;
      }
      nextSlide.scrollTop = scrollPlacement === 'end' ? nextSlide.scrollHeight : 0;
    }, 0);
  }, [slideCount]);
  const slideClassName = (index: number, extraClass = '') =>
    [
      'nsp-showcase-slide',
      extraClass,
      documentMode || activeSlide === index ? 'is-active' : activeSlide > index ? 'is-before' : 'is-after',
    ]
      .filter(Boolean)
      .join(' ');
  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if ((event.pointerType === 'mouse' && event.button !== 0) || target.closest('a, button, input, textarea, select, [contenteditable]:not([contenteditable="false"])')) {
      return;
    }
    dragStartY.current = event.clientY;
    dragOffsetRef.current = 0;
    setDragOffset(0);
    setIsDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) {
      return;
    }
    const nextOffset = Math.max(-180, Math.min(180, event.clientY - dragStartY.current));
    dragOffsetRef.current = nextOffset;
    setDragOffset(nextOffset);
  };
  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) {
      return;
    }
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    const finalOffset = dragOffsetRef.current;
    dragStartY.current = null;
    dragOffsetRef.current = 0;
    setDragOffset(0);
    setIsDragging(false);
    if (Math.abs(finalOffset) > 72) {
      goToSlide(activeSlide + (finalOffset < 0 ? 1 : -1));
    }
  };
  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (Math.abs(event.deltaY) < 18 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) {
      return;
    }
    const activeSlideElement = slideRefs.current[activeSlide];
    if (activeSlideElement) {
      const maxScrollTop = activeSlideElement.scrollHeight - activeSlideElement.clientHeight;
      const isScrollable = maxScrollTop > 2;
      const shouldScrollDown = event.deltaY > 0 && activeSlideElement.scrollTop < maxScrollTop - 2;
      const shouldScrollUp = event.deltaY < 0 && activeSlideElement.scrollTop > 2;

      if (isScrollable && (shouldScrollDown || shouldScrollUp)) {
        event.preventDefault();
        activeSlideElement.scrollBy({ top: event.deltaY, left: 0, behavior: 'auto' });
        return;
      }
    }

    event.preventDefault();
    const now = Date.now();
    if (now - wheelLockRef.current < 560) {
      return;
    }
    wheelLockRef.current = now;
    const direction = event.deltaY > 0 ? 1 : -1;
    goToSlide(activeSlide + direction, direction > 0 ? 'start' : 'end');
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing ||
      (event.target as HTMLElement).closest('a, button, input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (['ArrowDown', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      goToSlide(activeSlide + 1);
    }
    if (['ArrowUp', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      goToSlide(activeSlide - 1);
    }
    if (event.key === 'Home') {
      event.preventDefault();
      goToSlide(0);
    }
    if (event.key === 'End') {
      event.preventDefault();
      goToSlide(slideCount - 1);
    }
  };
  const trackTilt = isDragging ? Math.max(-3.5, Math.min(3.5, -dragOffset / 44)) : 0;
  const trackTransform = `translate3d(0, calc(-${activeSlide * 100}% + ${dragOffset}px), 0) rotateX(${trackTilt}deg)`;

  return (
    <main className="nsp-showcase nsp-rds-scope" data-document={documentMode || undefined}>
      <style data-nsp-style="redwood-primitives">{redwoodPrimitiveCss}</style>
      <style data-nsp-style="showcase">{showcaseCss}</style>
      <div className="nsp-deck-shell">
        <aside className="nsp-deck-rail">
          <div className="nsp-deck-brand">
            <img alt="" height="40" width="40" src={imageUrl('/icon/96.png')} />
            <span>Free, open-source NetSuite extension</span>
            <strong>RaccoDeck</strong>
          </div>

          <nav aria-label={t('showcaseSlidesLabel', 'Showcase slides')} className="nsp-showcase-nav">
            {SHOWCASE_SLIDES.map((slide, index) => {
              const label = slide.id === 'components' ? translate('showcaseUiKitSlide') : t(`showcaseSlide_${slide.id}`, slide.label);
              const content = <><span>{String(index + 1).padStart(2, '0')}</span>{label}</>;
              return documentMode ? <a href={`#${slide.id}`} key={slide.id}>{content}</a> : (
              <button
                aria-current={activeSlide === index ? 'step' : undefined}
                aria-pressed={activeSlide === index}
                className={activeSlide === index ? 'is-active' : ''}
                key={slide.id}
                onClick={() => goToSlide(index)}
                type="button"
              >
                {content}
              </button>
              );
            })}
          </nav>

          <div className="nsp-deck-rail-footer" aria-label={t('showcaseProjectSignals', 'Project signals')}>
            {metrics.slice(0, 2).map((metric) => (
              <div className="nsp-rail-metric" key={metric.label}>
                <strong>{metric.value}</strong>
                <span>{metric.label}</span>
              </div>
            ))}
          </div>
        </aside>

        <section className="nsp-deck-main" aria-label={t('showcaseSlideshowLabel', 'Showcase slideshow')}>
          {!documentMode && <header className="nsp-deck-topbar">
            <div>
              <span aria-live="polite">{t('showcaseSlidePosition', 'Slide')} {activeSlide + 1} {t('showcaseSlideOf', 'of')} {slideCount}</span>
              <strong>{currentSlide.id === 'components' ? translate('showcaseUiKitSlide') : t(`showcaseSlide_${currentSlide.id}`, currentSlide.label)}</strong>
            </div>
            <div className="nsp-deck-controls" aria-label={t('showcaseSlideControls', 'Slide controls')}>
              <button aria-label={t('showcasePreviousSlide', 'Previous slide')} onClick={() => goToSlide(activeSlide - 1)} type="button">
                <ArrowUp aria-hidden="true" size={16} />
              </button>
              <div className="nsp-progress-dots" aria-hidden="true">
                {SHOWCASE_SLIDES.map((slide, index) => (
                  <span className={activeSlide === index ? 'is-active' : ''} key={slide.id} />
                ))}
              </div>
              <button aria-label={t('showcaseNextSlide', 'Next slide')} onClick={() => goToSlide(activeSlide + 1)} type="button">
                <ArrowDown aria-hidden="true" size={16} />
              </button>
            </div>
          </header>}

          <div
            aria-label={documentMode ? undefined : t('showcaseNavigationHelp', 'Showcase slides. Use mouse wheel, vertical drag, or arrow keys to move between slides.')}
            className={isDragging ? 'nsp-slide-viewport is-dragging' : 'nsp-slide-viewport'}
            onKeyDown={handleKeyDown}
            onPointerCancel={finishDrag}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={finishDrag}
            onWheelCapture={handleWheel}
            role={documentMode ? undefined : 'region'}
            tabIndex={documentMode ? undefined : 0}
          >
            <div className="nsp-slide-track" style={documentMode ? undefined : { transform: trackTransform }}>
              <section
                aria-hidden={!documentMode && activeSlide !== 0}
                className={slideClassName(0, 'nsp-hero')}
                id="mission"
                ref={setSlideRef(0)}
              >
                <div className="nsp-hero-copy">
                  <p className="nsp-eyebrow">{translate('appTagline')}</p>
                  <h1>RaccoDeck</h1>
                  <p className="nsp-lede">
                    {translate('showcaseIntro')}
                  </p>
                  <ul className="nsp-workflow-examples">
                    <li><GitBranch size={19} /><a href={`${PROJECT_REPOSITORY_URL}/tree/main/src/modules/suiteql-query-visualizer`} rel="noreferrer" target="_blank">{translate('showcaseJoins')}</a></li>
                    <li><Layers size={19} /><a href={`${PROJECT_REPOSITORY_URL}/tree/main/src/modules/transaction-journey-map`} rel="noreferrer" target="_blank">{translate('showcaseJourney')}</a></li>
                  </ul>
                  <p className="nsp-beta-note">{translate('showcaseBetaStatus')}</p>
                  <div className="nsp-showcase-actions">
                    <a className="nsp-primary-link" href={PROJECT_BETA_URL} rel="noreferrer" target="_blank">
                      <BookOpen size={17} />
                      {translate('showcaseTestBeta')}
                    </a>
                    <a href={PROJECT_REPOSITORY_URL} rel="noreferrer" target="_blank">
                      <GitBranch size={17} />
                      Inspect source
                    </a>
                  </div>
                </div>
                <div className="nsp-hero-visual">
                  <JourneyExample />
                  <div aria-label={t('showcaseProjectSignals', 'Project signals')} className="nsp-metric-grid">
                    {metrics.map((metric) => (
                      <div className="nsp-showcase-metric" key={metric.label}>
                        <strong>{metric.value}</strong>
                        <span>{metric.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 1}
                className={slideClassName(1, 'nsp-open-source')}
                id="trust"
                ref={setSlideRef(1)}
              >
                <div>
                  <p className="nsp-eyebrow">Why teams can trust it</p>
                  <h2>Trust you can inspect before you install</h2>
                  <p>
                    RaccoDeck is built for the moment when a NetSuite team wants productivity gains but cannot justify another
                    opaque browser dependency. The source is public, the module boundaries are explicit, and the risky surfaces
                    are intentionally separated from the everyday read/export tools.
                  </p>
                </div>
                <div className="nsp-principle-grid">
                  <Principle icon={<Scale size={18} />} title="Free, not freemium" text="RaccoDeck stays free and open-source; support links never unlock paid-only RaccoDeck features." url={PROJECT_LICENSE_URL} />
                  <Principle icon={<HeartHandshake size={18} />} title="Credited by design" text="Known public extensions are cited by profile, creator, and store or evidence link wherever available." />
                  <Principle icon={<ShieldCheck size={18} />} title={t('showcaseRiskVisible', 'Risk is visible')} text={t('showcaseConfiguredDefaults', 'Configured defaults depend on the distribution. Explicit preferences are preserved; higher-risk modules require acknowledgement when enabled.')} />
                  <Principle icon={<Layers size={18} />} title="Auditable modules" text="Each feature declares ownership, browser support, risk level, NetSuite API assumptions, and cleanup expectations." />
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 2}
                className={slideClassName(2)}
                id="modules"
                ref={setSlideRef(2)}
              >
                <div className="nsp-slide-heading">
                  <p className="nsp-eyebrow">What we are building</p>
                  <h2>{translate('showcaseModulesTitle')}</h2>
                  <p>
                    {translate('showcaseModulesIntro')}
                  </p>
                </div>
                <div className="nsp-feature-showcase-grid">
                  {recommendedFeatures.map((feature) => (
                    <FeatureTile feature={feature} key={feature.id} />
                  ))}
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 3}
                className={slideClassName(3)}
                id="components"
                ref={setSlideRef(3)}
              >
                <div className="nsp-slide-heading">
                  <p className="nsp-eyebrow">{translate('showcaseUiKitEyebrow')}</p>
                  <h2>{translate('showcaseUiKitTitle')}</h2>
                  <p>{translate('showcaseUiKitDescription')}</p>
                </div>
                <div className="nsp-component-gallery" data-testid="showcase-component-gallery">
                  <section>
                    <h3>{translate('showcaseUiKitButtons')}</h3>
                    <div className="nsp-component-row">
                      <RedwoodButton icon="check" variant="primary">{translate('showcaseUiKitPrimary')}</RedwoodButton>
                      <RedwoodButton icon="settings">{translate('showcaseUiKitSecondary')}</RedwoodButton>
                      <RedwoodButton icon="eye" variant="ghost">{translate('showcaseUiKitGhost')}</RedwoodButton>
                    </div>
                  </section>
                  <section>
                    <h3>{translate('showcaseUiKitFields')}</h3>
                    <RedwoodField description={translate('showcaseUiKitSearchHelp')} label={translate('showcaseUiKitSearchLabel')}>
                      <input onChange={(event) => setGalleryQuery(event.currentTarget.value)} type="search" value={galleryQuery} />
                    </RedwoodField>
                  </section>
                  <section>
                    <h3>{translate('showcaseUiKitStatuses')}</h3>
                    <div className="nsp-component-stack">
                      <RedwoodStatus tone="success">{translate('showcaseUiKitReady')}</RedwoodStatus>
                      <RedwoodStatus tone="warning">{translate('showcaseUiKitWarning')}</RedwoodStatus>
                      <div className="nsp-component-row">
                        <RedwoodBadge tone="info">{translate('featureRiskRead')}</RedwoodBadge>
                        <RedwoodBadge tone="warning">{translate('featureRiskWrite')}</RedwoodBadge>
                      </div>
                    </div>
                  </section>
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 4}
                className={slideClassName(4)}
                id="sources"
                ref={setSlideRef(4)}
              >
                <div className="nsp-slide-heading">
                  <p className="nsp-eyebrow">Clean-room acknowledgements</p>
                  <h2>{translate('showcaseCreditsTitle')}</h2>
                  <p>{translate('showcaseEarlySupporters')}</p>
                  <p>
                    {beforeUtilsLink}
                    <a href={NETSUITE_UTILS.chromeWebStoreUrl} rel="noreferrer" target="_blank">{NETSUITE_UTILS.name}</a>
                    {afterUtilsLink}
                  </p>
                  <p>
                    RaccoDeck cites the public extensions and userscripts that shaped the roadmap so
                    users can trace the lineage and authors can review how their work is represented. These citations do not
                    imply endorsement, contribution, or copied implementation.
                  </p>
                </div>
                <div className="nsp-source-index">
                  {sourceTiles.map((tile) => (
                    <SourceCitationRow tile={tile} key={tile.credit.id} />
                  ))}
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 5}
                className={slideClassName(5)}
                id="downloads"
                ref={setSlideRef(5)}
              >
                <div className="nsp-slide-heading">
                  <p className="nsp-eyebrow">Support the ecosystem too</p>
                  <h2>Install the originals, support their authors, choose what works</h2>
                  <p>
                    RaccoDeck is free and open-source, but the NetSuite extension ecosystem existed first. If a public Chrome Web
                    Store or project page is known, the tile links to it directly. Buy Me a Coffee links are shown only when the
                    public profile exposes one, and support never changes RaccoDeck feature access.
                  </p>
                  <p>
                    {translate('showcaseOriginalAuthorsInvite')}{' '}
                    <a href={PROJECT_COMPARE_URL} rel="noreferrer" target="_blank">{translate('showcaseOriginalAuthorsAction')}</a>
                  </p>
                </div>
                <div className="nsp-download-grid">
                  {extensionTiles.map((tile) => (
                    <DownloadTile tile={tile} key={tile.credit.id} />
                  ))}
                </div>
              </section>

              <section
                aria-hidden={!documentMode && activeSlide !== 6}
                className={slideClassName(6, 'nsp-closing')}
                id="authors"
                ref={setSlideRef(6)}
              >
                <div>
                  <p className="nsp-eyebrow">{translate('showcaseContributorsEyebrow')}</p>
                  <h2>{translate('showcaseContributeTitle')}</h2>
                  <p>
                    {translate('showcaseContributeSteps')}
                  </p>
                  <div className="nsp-showcase-actions">
                    <a className="nsp-primary-link" href={PROJECT_COMPARE_URL} rel="noreferrer" target="_blank">
                      <GitBranch size={17} />
                      {translate('showcasePullRequest')}
                    </a>
                    <a href={PROJECT_CONTRIBUTING_URL} rel="noreferrer" target="_blank">
                      <BookOpen size={17} />
                      {translate('showcaseContributorGuide')}
                    </a>
                    <a href={PROJECT_ISSUES_URL} rel="noreferrer" target="_blank">
                      <ExternalLink size={17} />
                      {translate('showcaseDiscussIssue')}
                    </a>
                  </div>
                </div>
                <img
                  alt="Redacted RaccoDeck options screenshot"
                  className="nsp-closing-shot"
                  src={imageUrl('/guide/screenshots/options-redwood-redacted.svg')}
                />
              </section>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

// Synthetic linked records for the order-to-cash example, in the module's stage order.
const JOURNEY_EXAMPLE = [
  { label: 'recordDirectNavigatorTypeSalesOrder', icon: 'clipboard', record: 'SO-1042' },
  { label: 'showcaseJourneyFulfillment', icon: 'package', record: 'IF-0218' },
  { label: 'recordDirectNavigatorTypeInvoice', icon: 'list', record: 'INV-0637' },
  { label: 'showcaseJourneyPayment', icon: 'check', record: 'PMT-0184' },
] as const;

function JourneyExample() {
  return (
    <figure className="nsp-journey-example">
      <figcaption>
        <span>{translate('showcaseJourneyExample')}</span>
        <strong>{translate('featureTransactionJourneyMapName')}</strong>
      </figcaption>
      <ol role="list">
        {JOURNEY_EXAMPLE.map(stage => (
          <li key={stage.record}>
            <span className="nsp-journey-node"><FeatureIcon iconKey={stage.icon} size={18} /></span>
            <strong>{translate(stage.label)}</strong>
            <code>{stage.record}</code>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function FeatureTile({ feature }: { feature: RegisteredFeatureDefinition }) {
  return (
    <article className="nsp-feature-showcase-card">
      <span className="nsp-icon-shell">
        <FeatureIcon iconKey={feature.iconKey} size={18} />
      </span>
      <div>
        <h3>{translate(feature.nameKey as MessageKey, { fallback: feature.id })}</h3>
        <p>{translate(feature.descriptionKey as MessageKey)}</p>
      </div>
      <div className="nsp-pill-row">
        <span>{featureGroupLabels[feature.groupKey]}</span>
        <span>{feature.riskLevel}</span>
      </div>
    </article>
  );
}

function Principle({ icon, text, title, url }: { icon: React.ReactNode; text: string; title: string; url?: string }) {
  const body = (
    <>
      <span className="nsp-icon-shell">{icon}</span>
      <strong>{title}</strong>
      <p>{text}</p>
    </>
  );

  if (!url) return <article className="nsp-principle">{body}</article>;

  return (
    <a className="nsp-principle nsp-principle-link" href={url} rel="noreferrer" target="_blank">
      {body}
    </a>
  );
}

function SourceCitationRow({ tile }: { tile: ShowcaseTile }) {
  const { credit, links } = tile;
  const primaryLink = links[0];

  return (
    <article className="nsp-source-row">
      <div>
        <h3>{credit.name}</h3>
        <p>{credit.creatorName}</p>
      </div>
      <div className="nsp-pill-row">
        <span>{t(`showcaseSourceType_${credit.sourceType.replaceAll('-', '_')}`, sourceTypeLabel(credit.sourceType))}</span>
        <span>{t(`showcaseSourceVerification_${credit.verification.replaceAll('-', '_')}`, verificationLabel(credit.verification))}</span>
        {credit.commercialPriority ? <span className="is-warning">{t('showcaseCommercialSuite', 'Commercial suite')}</span> : null}
      </div>
      <div className="nsp-source-links">
        {primaryLink ? (
          <a href={primaryLink.url} rel="noreferrer" target="_blank">
            {primaryLink.label}
            <ExternalLink size={13} />
          </a>
        ) : (
          <span>{t('showcaseNoPublicLink', 'No public link recorded')}</span>
        )}
      </div>
    </article>
  );
}

function DownloadTile({ tile }: { tile: ShowcaseTile }) {
  const { credit, downloadUrl, links } = tile;

  return (
    <article className="nsp-download-card">
      <div className="nsp-download-title">
        <span className="nsp-download-initial" aria-hidden="true">
          <Layers size={19} />
        </span>
        <div>
          <h3>{credit.name}</h3>
          <p>{credit.creatorName}</p>
        </div>
      </div>
      <div className="nsp-pill-row">
        <span>{t(`showcaseSourceVerification_${credit.verification.replaceAll('-', '_')}`, verificationLabel(credit.verification))}</span>
        {credit.commercialPriority ? <span className="is-warning">{t('showcaseCommercialSuite', 'Commercial suite')}</span> : null}
      </div>
      <div className="nsp-download-actions">
        {downloadUrl ? (
          <a className="nsp-primary-link" href={downloadUrl} rel="noreferrer" target="_blank">
            <Download size={15} />
            {translate('showcaseDownloadView')}
          </a>
        ) : (
          <span className="nsp-muted">{t('showcaseNoDownloadLink', 'No public download link recorded')}</span>
        )}
        {links
          .filter((link) => link.url !== downloadUrl)
          .slice(0, 2)
          .map((link) => (
            <a href={link.url} key={link.url} rel="noreferrer" target="_blank">
              {link.label}
              <ExternalLink size={13} />
            </a>
          ))}
      </div>
      <FundingLinks funding={credit.funding} />
    </article>
  );
}

function FundingLinks({ funding }: { funding: readonly FundingLink[] }) {
  if (!funding.length) return null;

  return (
    <div className="nsp-funding-row">
      {funding.map((link) => {
        const isCoffee = link.platform === 'buy-me-a-coffee' || /(^|\.)buymeacoffee\.com$/i.test(new URL(link.url).hostname);
        return (
          <a
            className={isCoffee ? 'nsp-funding-link is-buy-me-a-coffee' : 'nsp-funding-link'}
            href={link.url}
            key={link.url}
            rel="noreferrer"
            target="_blank"
          >
            {isCoffee ? <Coffee aria-hidden="true" size={14} /> : <Sparkles aria-hidden="true" size={14} />}
            {link.label}
          </a>
        );
      })}
    </div>
  );
}

function assetUrl(path: string): string {
  try {
    return (browser.runtime.getURL as (assetPath: string) => string)(path);
  } catch {
    return path;
  }
}

const showcaseCss = `
  .nsp-showcase {
    --nsp-bg: var(--nsp-rds-surface-page);
    --nsp-panel: var(--nsp-rds-surface-base);
    --nsp-soft: var(--nsp-rds-surface-subtle);
    --nsp-ink: var(--nsp-rds-text-primary);
    --nsp-muted: var(--nsp-rds-text-secondary);
    --nsp-line: var(--nsp-rds-border-divider);
    --nsp-line-strong: var(--nsp-rds-border-enabled);
    --nsp-blue: var(--nsp-rds-text-link);
    --nsp-blue-dark: var(--nsp-rds-text-link);
    --nsp-teal: var(--nsp-rds-text-info);
    --nsp-amber: var(--nsp-rds-text-warning);
    --nsp-rail: #173d4d;
    --nsp-rail-soft: #2f6678;
    --nsp-redwood-band: linear-gradient(110deg, #244b5a 0 10%, #d9bd62 10% 16%, #315f6f 16% 28%, #b7d6dd 28% 36%, #244b5a 36% 50%, #d9bd62 50% 55%, #315f6f 55% 72%, #b7d6dd 72% 82%, #244b5a 82% 100%);
    --nsp-slide-end-gap: clamp(72px, 11vh, 132px);
    --nsp-slide-x: max(28px, calc((100vw - 1428px) / 2 + 40px));
    --nsp-slide-y: 44px;
  }
  .nsp-showcase, .nsp-showcase * { box-sizing: border-box; }
  .nsp-showcase :is(button, a, input, textarea, select):focus-visible {
    outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px;
  }
  .nsp-showcase {
    background: var(--nsp-bg);
    color: var(--nsp-ink);
    font-family: var(--nsp-rds-font-primary);
    height: 100%;
    padding-top: 6px;
    position: relative;
  }
  .nsp-showcase::before {
    background: var(--nsp-redwood-band);
    content: "";
    height: 6px;
    left: 0;
    position: fixed;
    right: 0;
    top: 0;
    z-index: 20;
  }
  .nsp-deck-shell {
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    height: calc(100vh - 6px);
    min-height: 0;
  }
  .nsp-deck-rail {
    background: var(--nsp-rail);
    color: #fff;
    display: grid;
    gap: 24px;
    grid-template-rows: auto minmax(0, 1fr) auto;
    min-height: 0;
    padding: 24px 16px 18px;
  }
  .nsp-deck-brand {
    border-bottom: 1px solid rgba(255,255,255,.22);
    display: grid;
    gap: 5px;
    padding-bottom: 16px;
  }
  .nsp-deck-brand img {
    border-radius: 8px;
    grid-row: span 2;
  }
  .nsp-deck-brand {
    align-items: center;
    column-gap: 10px;
    grid-template-columns: auto minmax(0, 1fr);
  }
  .nsp-deck-brand span {
    color: rgba(255,255,255,.72);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0;
    line-height: 1.35;
    text-transform: uppercase;
  }
  .nsp-deck-brand strong {
    font-size: 23px;
    line-height: 1.08;
  }
  .nsp-showcase-nav {
    align-content: start;
    display: grid;
    gap: 8px;
    min-width: 0;
    overflow: auto;
    padding-right: 3px;
    scrollbar-width: none;
  }
  .nsp-showcase-nav::-webkit-scrollbar {
    display: none;
  }
  .nsp-showcase-nav button {
    align-items: center;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 5px;
    color: rgba(255,255,255,.82);
    cursor: pointer;
    display: flex;
    gap: 9px;
    font-size: 13px;
    font-weight: 700;
    justify-content: start;
    min-height: 38px;
    padding: 8px 10px;
    text-align: left;
  }
  .nsp-showcase-nav button span {
    color: rgba(255,255,255,.58);
    font-size: 11px;
    min-width: 22px;
  }
  .nsp-showcase-nav button:hover,
  .nsp-showcase-nav button.is-active {
    background: #244f5f;
    border-color: rgba(255,255,255,.16);
    color: #fff;
  }
  .nsp-showcase-nav button.is-active {
    box-shadow: inset 3px 0 0 #d7c06d;
  }
  .nsp-deck-rail-footer {
    display: grid;
    gap: 8px;
    grid-template-columns: 1fr 1fr;
  }
  .nsp-rail-metric {
    border: 1px solid rgba(255,255,255,.2);
    border-radius: 5px;
    display: grid;
    gap: 2px;
    padding: 10px;
  }
  .nsp-rail-metric strong {
    font-size: 22px;
    line-height: 1.1;
  }
  .nsp-rail-metric span {
    color: rgba(255,255,255,.72);
    font-size: 11px;
  }
  .nsp-deck-main {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .nsp-deck-topbar {
    align-items: center;
    border-bottom: 1px solid var(--nsp-line);
    display: flex;
    gap: 16px;
    justify-content: space-between;
    min-height: 66px;
    padding: 12px 26px;
    position: relative;
  }
  .nsp-deck-topbar > div:first-child {
    display: grid;
    gap: 2px;
  }
  .nsp-deck-topbar span {
    color: var(--nsp-muted);
    font-size: 12px;
  }
  .nsp-deck-topbar strong {
    font-size: 17px;
  }
  .nsp-deck-controls {
    align-items: center;
    display: flex;
    gap: 12px;
    position: absolute;
    right: 26px;
    top: 12px;
    z-index: 5;
  }
  .nsp-deck-controls button {
    align-items: center;
    background: var(--nsp-panel);
    border: 1px solid var(--nsp-line-strong);
    border-radius: 5px;
    color: var(--nsp-blue-dark);
    cursor: pointer;
    display: inline-flex;
    height: 36px;
    justify-content: center;
    width: 36px;
  }
  .nsp-deck-controls button:hover {
    background: var(--nsp-rds-surface-selected);
    border-color: var(--nsp-blue);
  }
  .nsp-progress-dots {
    align-items: center;
    display: grid;
    gap: 5px;
    justify-items: center;
  }
  .nsp-progress-dots span {
    background: var(--nsp-rds-border-divider);
    border-radius: 999px;
    height: 18px;
    width: 7px;
  }
  .nsp-progress-dots span.is-active {
    background: var(--nsp-teal);
    height: 34px;
  }
  .nsp-slide-viewport {
    cursor: grab;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    perspective: 1500px;
    touch-action: none;
  }
  .nsp-slide-viewport.is-dragging {
    cursor: grabbing;
  }
  .nsp-slide-viewport:focus-visible {
    outline: 3px solid rgba(8,121,148,.32);
    outline-offset: -3px;
  }
  .nsp-slide-track {
    display: flex;
    flex-direction: column;
    height: 100%;
    transform-style: preserve-3d;
    transition: transform .48s cubic-bezier(.2,.8,.2,1);
    will-change: transform;
  }
  .nsp-slide-viewport.is-dragging .nsp-slide-track {
    transition: transform .08s linear;
  }
  .nsp-showcase-slide {
    display: grid;
    flex: 0 0 100%;
    gap: 22px;
    height: 100%;
    min-height: 0;
    min-width: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: var(--nsp-slide-y) var(--nsp-slide-x) calc(var(--nsp-slide-y) + var(--nsp-slide-end-gap));
    scrollbar-width: none;
    transform: scale(.96) translateZ(-72px);
    transform-origin: center;
    transition: opacity .36s ease, transform .48s cubic-bezier(.2,.8,.2,1), filter .36s ease;
    visibility: hidden;
  }
  .nsp-showcase-slide::-webkit-scrollbar {
    display: none;
  }
  .nsp-showcase-slide.is-active {
    filter: none;
    opacity: 1;
    transform: scale(1) translateZ(0);
    visibility: visible;
  }
  .nsp-showcase-slide.is-before,
  .nsp-showcase-slide.is-after {
    filter: blur(1px);
    opacity: .2;
  }
  .nsp-showcase-slide.is-before {
    transform: scale(.94) rotateX(8deg) translateZ(-120px);
  }
  .nsp-showcase-slide.is-after {
    transform: scale(.94) rotateX(-8deg) translateZ(-120px);
  }
  .nsp-hero {
    align-items: center;
    grid-template-areas:
      "copy visual";
    grid-template-columns: minmax(390px, .95fr) minmax(360px, 520px);
    grid-template-rows: auto;
    isolation: isolate;
    overflow-x: hidden;
    overflow-y: auto;
    position: relative;
  }
  .nsp-hero::before {
    background: var(--nsp-bg);
    content: "";
    inset: 0;
    position: absolute;
    z-index: -1;
  }
  .nsp-hero-copy {
    grid-area: copy;
    justify-self: end;
    max-width: 690px;
    position: relative;
    z-index: 1;
  }
  .nsp-hero-visual {
    align-self: center;
    display: grid;
    gap: 18px;
    grid-area: visual;
    justify-self: stretch;
    max-width: 520px;
    min-width: 0;
    position: relative;
    z-index: 1;
  }
  .nsp-eyebrow {
    color: var(--nsp-muted);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0;
    margin: 0 0 8px;
    text-transform: uppercase;
  }
  .nsp-showcase h1,
  .nsp-showcase h2,
  .nsp-showcase h3,
  .nsp-showcase p {
    margin-top: 0;
  }
  .nsp-showcase h1 {
    font-size: 54px;
    line-height: 1.03;
    margin-bottom: 14px;
  }
  .nsp-showcase h2 {
    font-size: 34px;
    line-height: 1.1;
    margin-bottom: 10px;
  }
  .nsp-showcase h3 {
    font-size: 15px;
    line-height: 1.25;
    margin-bottom: 4px;
  }
  .nsp-showcase p {
    color: var(--nsp-muted);
    line-height: 1.55;
  }
  .nsp-lede {
    font-size: 18px;
    max-width: 780px;
  }
  .nsp-workflow-examples {
    display: grid;
    gap: 12px;
    list-style: none;
    margin: 18px 0;
    padding: 0;
  }
  .nsp-workflow-examples li {
    align-items: baseline;
    color: var(--nsp-teal);
    display: grid;
    gap: 9px;
    grid-template-columns: 19px minmax(0, 1fr);
  }
  .nsp-workflow-examples a {
    color: var(--nsp-ink);
    font-size: 17px;
    font-weight: 650;
    line-height: 1.4;
    text-decoration-color: var(--nsp-line-strong);
    text-underline-offset: 4px;
  }
  .nsp-workflow-examples a:hover { color: var(--nsp-blue); }
  .nsp-beta-note { max-width: 52ch; }
  .nsp-workflow-examples svg {
    align-self: start;
    margin-top: 2px;
  }
  .nsp-showcase-actions,
  .nsp-download-actions,
  .nsp-source-links,
  .nsp-funding-row {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .nsp-showcase-actions a,
  .nsp-showcase-actions button,
  .nsp-download-actions a,
  .nsp-source-links a {
    align-items: center;
    background: var(--nsp-panel);
    border: 1px solid var(--nsp-line-strong);
    border-radius: 4px;
    color: var(--nsp-blue-dark);
    cursor: pointer;
    display: inline-flex;
    font: inherit;
    font-weight: 700;
    gap: 6px;
    min-height: 34px;
    padding: 7px 10px;
    text-decoration: none;
  }
  .nsp-showcase-actions .nsp-primary-link,
  .nsp-download-actions .nsp-primary-link {
    background: var(--nsp-rds-button-primary-surface);
    border-color: var(--nsp-rds-button-primary-surface);
    color: var(--nsp-rds-button-primary-text);
  }
  .nsp-slide-heading p a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 0.15em;
  }
  .nsp-showcase a:focus-visible,
  .nsp-showcase button:focus-visible {
    outline: 2px solid var(--nsp-teal);
    outline-offset: 2px;
  }
  .nsp-metric-grid {
    display: grid;
    gap: 10px;
    grid-template-columns: repeat(2, minmax(120px, 1fr));
    position: relative;
    z-index: 1;
  }
  .nsp-showcase-metric,
  .nsp-feature-showcase-card,
  .nsp-principle,
  .nsp-source-row,
  .nsp-download-card {
    background: var(--nsp-panel);
    border: 1px solid var(--nsp-line);
    border-radius: 6px;
  }
  .nsp-showcase-metric {
    display: grid;
    gap: 2px;
    padding: 14px;
  }
  .nsp-showcase-metric strong {
    font-size: 25px;
  }
  .nsp-showcase-metric span {
    color: var(--nsp-muted);
    font-size: 13px;
  }
  .nsp-closing-shot {
    background: var(--nsp-rds-surface-subtle);
    border: 1px solid var(--nsp-line);
    border-radius: 6px;
    box-shadow: 0 16px 46px rgba(31, 49, 56, .16);
    width: min(860px, 100%);
  }
  .nsp-journey-example {
    background: var(--nsp-panel);
    border: 1px solid var(--nsp-line);
    border-radius: 8px;
    box-shadow: 0 12px 36px rgba(31, 49, 56, .12);
    margin: 0;
    overflow: hidden;
  }
  .nsp-journey-example figcaption {
    background: var(--nsp-rail);
    color: white;
    display: grid;
    gap: 6px;
    padding: 16px 20px;
  }
  .nsp-journey-example figcaption span {
    color: #cee0e4;
    font-size: 12px;
    font-weight: 600;
  }
  .nsp-journey-example figcaption strong { font-size: 22px; line-height: 1.2; }
  .nsp-journey-example ol { list-style: none; margin: 0; padding: 8px 20px; }
  .nsp-journey-example li {
    align-items: center;
    display: grid;
    gap: 12px;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    min-height: 47px;
    position: relative;
  }
  .nsp-journey-example li:not(:last-child)::after {
    background: var(--nsp-line-strong);
    bottom: -16px;
    content: "";
    left: 15px;
    position: absolute;
    top: calc(50% + 16px);
    width: 2px;
  }
  .nsp-journey-node {
    align-items: center;
    background: var(--nsp-rds-surface-selected);
    border: 1px solid var(--nsp-line-strong);
    border-radius: 50%;
    color: var(--nsp-blue-dark);
    display: inline-flex;
    height: 32px;
    justify-content: center;
    position: relative;
  }
  .nsp-journey-example li strong { font-size: 15px; }
  .nsp-journey-example li code { color: var(--nsp-muted); font-size: 13px; }
  .nsp-journey-example li:last-child .nsp-journey-node {
    background: var(--nsp-rds-surface-success); color: var(--nsp-rds-text-success);
  }
  .nsp-open-source,
  .nsp-closing {
    align-items: center;
    grid-template-columns: minmax(320px, .8fr) minmax(320px, 1.2fr);
  }
  .nsp-principle-grid,
  .nsp-feature-showcase-grid,
  .nsp-download-grid {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  }
  .nsp-principle {
    color: inherit;
    display: grid;
    gap: 8px;
    padding: 14px;
    text-decoration: none;
  }
  .nsp-principle p {
    margin: 0;
  }
  .nsp-principle-link:hover {
    border-color: var(--nsp-rds-border-selected);
  }
  .nsp-slide-heading {
    max-width: 860px;
  }
  .nsp-feature-showcase-card {
    display: grid;
    gap: 10px;
    grid-template-rows: auto minmax(118px, 1fr) auto;
    padding: 14px;
  }
  .nsp-component-gallery {
    display: grid;
    gap: var(--nsp-rds-space-md);
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .nsp-component-gallery > section {
    background: var(--nsp-rds-surface-base);
    border: 1px solid var(--nsp-rds-border-divider);
    border-radius: var(--nsp-rds-radius-lg);
    box-shadow: var(--nsp-rds-shadow-xs);
    display: grid;
    gap: var(--nsp-rds-space-md);
    padding: var(--nsp-rds-space-lg);
  }
  .nsp-component-gallery h3 { margin: 0; }
  .nsp-component-gallery input { width: 100%; }
  .nsp-component-row { align-items: center; display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); }
  .nsp-component-stack { display: grid; gap: var(--nsp-rds-space-sm); }
  .nsp-feature-showcase-card p,
  .nsp-download-card p,
  .nsp-source-row p {
    margin-bottom: 0;
  }
  .nsp-icon-shell {
    align-items: center;
    background: var(--nsp-rds-surface-selected);
    border-radius: 4px;
    color: var(--nsp-blue);
    display: inline-flex;
    height: 34px;
    justify-content: center;
    width: 34px;
  }
  .nsp-pill-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .nsp-download-card .nsp-pill-row {
    align-items: start;
    align-self: start;
    line-height: 1.25;
  }
  .nsp-pill-row span {
    background: var(--nsp-rds-surface-subtle);
    border: 1px solid var(--nsp-line);
    border-radius: 999px;
    color: var(--nsp-rds-text-primary);
    font-size: 12px;
    padding: 3px 8px;
  }
  .nsp-pill-row .is-warning {
    background: var(--nsp-rds-surface-warning);
    border-color: var(--nsp-rds-border-warning);
    color: var(--nsp-amber);
  }
  .nsp-source-index {
    display: grid;
    gap: 8px;
    padding-bottom: 8px;
  }
  .nsp-source-row {
    align-items: center;
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(220px, 1fr) minmax(260px, auto) minmax(160px, auto);
    padding: 12px;
  }
  .nsp-source-links span,
  .nsp-muted {
    color: var(--nsp-muted);
    font-size: 12px;
  }
  .nsp-download-card {
    display: grid;
    gap: 12px;
    grid-template-rows: auto auto minmax(76px, auto) auto;
    min-height: 244px;
    padding: 14px;
  }
  .nsp-download-title {
    align-items: center;
    display: grid;
    gap: 10px;
    grid-template-columns: 42px minmax(0, 1fr);
  }
  .nsp-download-initial {
    align-items: center;
    background: var(--nsp-rds-surface-selected);
    border: 1px solid var(--nsp-rds-border-enabled);
    border-radius: 6px;
    color: var(--nsp-blue-dark);
    display: flex;
    font-size: 20px;
    font-weight: 700;
    height: 42px;
    justify-content: center;
    width: 42px;
  }
  .nsp-download-actions {
    align-content: start;
  }
  .nsp-funding-link {
    align-items: center;
    display: inline-flex;
    gap: 5px;
  }
  .nsp-funding-link.is-buy-me-a-coffee {
    background: #ffdd00;
    border: 1px solid #d7b900;
    border-radius: 999px;
    color: #171717;
    font-weight: 700;
    min-height: 30px;
    padding: 5px 9px;
    text-decoration: none;
  }
  .nsp-funding-link.is-buy-me-a-coffee:hover,
  .nsp-funding-link.is-buy-me-a-coffee:focus-visible {
    background: #ffe866;
  }
  .nsp-closing-shot {
    grid-column: auto;
  }
  @media (prefers-reduced-motion: reduce) {
    .nsp-slide-track,
    .nsp-showcase-slide {
      transition: none;
    }
  }
  @media (max-width: 1080px) {
    .nsp-deck-shell {
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
    }
    .nsp-deck-rail {
      gap: 12px;
      grid-template-columns: minmax(190px, 1fr) minmax(0, 2fr);
      grid-template-rows: auto;
      min-width: 0;
      padding: 14px;
    }
    .nsp-deck-brand {
      border-bottom: 0;
      border-right: 1px solid rgba(255,255,255,.22);
      padding: 0 14px 0 0;
    }
    .nsp-showcase-nav {
      display: flex;
      overflow-x: auto;
      padding: 0;
    }
    .nsp-showcase-nav button {
      flex: 0 0 auto;
      min-width: 132px;
    }
    .nsp-deck-rail-footer {
      display: none;
    }
    .nsp-showcase-slide {
      --nsp-slide-x: 22px;
      --nsp-slide-y: 34px;
    }
  }
  @media (max-width: 900px) {
    .nsp-showcase-slide,
    .nsp-hero,
    .nsp-open-source,
    .nsp-closing {
      grid-template-columns: 1fr;
    }
    .nsp-hero {
      grid-template-areas:
        "copy"
        "visual";
      grid-template-rows: auto auto;
    }
    .nsp-hero-copy,
    .nsp-hero-visual {
      justify-self: stretch;
      max-width: none;
    }
    .nsp-showcase h1 {
      font-size: 38px;
    }
    .nsp-showcase h2 {
      font-size: 27px;
    }
    .nsp-source-row {
      grid-template-columns: 1fr;
    }
    .nsp-component-gallery { grid-template-columns: 1fr; }
    .nsp-closing-shot {
      grid-column: 1;
    }
  }
  @media (max-width: 640px) {
    .nsp-showcase {
      height: 100%;
      min-height: 0;
    }
    .nsp-deck-shell {
      height: calc(100vh - 6px);
      min-height: 0;
    }
    .nsp-deck-rail {
      display: grid;
      grid-template-columns: 1fr;
    }
    .nsp-deck-brand {
      border-right: 0;
      border-bottom: 1px solid rgba(255,255,255,.22);
      padding: 0 0 12px;
    }
    .nsp-deck-topbar {
      padding: 10px 14px;
    }
    .nsp-deck-controls {
      right: 14px;
      top: 10px;
    }
    .nsp-progress-dots {
      display: none;
    }
    .nsp-slide-viewport {
      height: 100%;
      min-height: 0;
    }
    .nsp-slide-track {
      height: 100%;
      min-height: 0;
    }
    .nsp-showcase-slide {
      height: 100%;
      min-height: 0;
      overflow-x: hidden;
      --nsp-slide-x: 16px;
      --nsp-slide-y: 26px;
    }
    .nsp-hero {
      align-items: start;
      min-width: 0;
    }
    .nsp-hero-copy,
    .nsp-workflow-examples,
    .nsp-showcase-actions {
      min-width: 0;
    }
    .nsp-showcase-actions a,
    .nsp-showcase-actions button {
      max-width: 100%;
      white-space: normal;
    }
    .nsp-hero::before {
      background: var(--nsp-bg);
    }
    .nsp-showcase h1 {
      font-size: 32px;
      line-height: 1.06;
    }
    .nsp-lede {
      font-size: 16px;
    }
    .nsp-metric-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .nsp-source-row {
      align-items: start;
    }
  }
`;
