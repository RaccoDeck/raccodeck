// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { buildHelpSearchUrl, findHelpArticle, isSupportedHelpUrl } from '../src/core/netsuite/help-routes';

declare const happyDOM: { setURL(value: string): void };
const publicUrl = 'https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_example.html';
beforeEach(() => {
  happyDOM.setURL(publicUrl);
  document.body.innerHTML = '<article><div class="ns-enhanced-page">Example help</div></article>';
});

describe('Help document boundary', () => {
  it.each([publicUrl, 'https://fixture.netsuite.com/help/helpcenter/en/example.html',
    'https://fixture.netsuite.com/suiteanswers/article?alias=EXAMPLE',
    'https://fixture.netsuite.com/suiteanswers/article/1234/section_example'])('admits the exact HTTPS help surface: %s', value => {
    expect(isSupportedHelpUrl(value)).toBe(true);
  });
  it.each([
    'http://docs.oracle.com/en/cloud/saas/netsuite/help.html',
    'https://docs.oracle.com/en/cloud/saas/other/help.html',
    'https://docs.oracle.com.evil.test/en/cloud/saas/netsuite/help.html',
    'https://fixture.netsuite.com/app/accounting/transactions/salesord.nl',
    'https://fixture.netsuite-staging.com/help/helpcenter/example.html',
    'https://user:password@docs.oracle.com/en/cloud/saas/netsuite/help.html',
    'https://docs.oracle.com:8443/en/cloud/saas/netsuite/help.html',
    'https://fixture.netsuite.com/suiteanswers/articles',
    'https://fixture.netsuite.com/suiteanswers/search',
  ])('rejects unrelated hosts/routes/authorities: %s', value => expect(isSupportedHelpUrl(value)).toBe(false));

  it('requires one bounded native article and rejects ambiguous/unrelated pages', () => {
    expect(findHelpArticle(document)?.tagName).toBe('ARTICLE');
    document.body.append(document.createElement('article'));
    expect(findHelpArticle(document)).toBeUndefined();
    document.body.innerHTML = '<div class="ns-enhanced-page">Example</div>';
    expect(findHelpArticle(document)?.className).toBe('ns-enhanced-page');
    happyDOM.setURL('https://fixture.netsuite.com/app/example.nl');
    expect(findHelpArticle(document)).toBeUndefined();
  });

  it('uses the native GET search with only bounded search scope fields', () => {
    document.body.insertAdjacentHTML('beforeend', '<form method="get" action="/search/?stale=1"><input type="search" name="q"><input type="hidden" name="book" value="help-book"><input type="hidden" name="lang" value="en"><input type="hidden" name="sessionToken" value="never-forward"></form>');
    const result = new URL(buildHelpSearchUrl(document, 'N/record & accents é')!);
    expect(result.origin).toBe('https://docs.oracle.com');
    expect(result.pathname).toBe('/search/');
    expect([...result.searchParams]).toEqual([['lang', 'en'], ['book', 'help-book'], ['q', 'N/record & accents é']]);
    expect(buildHelpSearchUrl(document, 'x'.repeat(257))).toBeUndefined();
    expect(buildHelpSearchUrl(document, ' ')).toBeUndefined();
  });

  it('admits only a complete unambiguous SuiteAnswers native article card', () => {
    happyDOM.setURL('https://fixture.netsuite.com/suiteanswers/article?alias=EXAMPLE');
    document.body.innerHTML = '<div class="help-center__article-detail__card"><div class="help-center__article__content__wrapper"><div class="help-center__article__content__style"><div class="help-center__article-heading-content"><h1>Example article</h1></div></div><div class="help-center__article__content__style"><p>Example help text</p></div></div></div>';
    expect(findHelpArticle(document)).toBe(document.body.firstElementChild);
    expect(buildHelpSearchUrl(document, 'Example')).toBeUndefined();
    document.body.append(document.body.firstElementChild!.cloneNode(true));
    expect(findHelpArticle(document)).toBeUndefined();
    document.body.lastElementChild!.remove();
    document.querySelector('h1')!.remove();
    expect(findHelpArticle(document)).toBeUndefined();
    document.body.innerHTML = '<article>Unverified SuiteAnswers structure</article>';
    expect(findHelpArticle(document)).toBeUndefined();
  });

  it.each(['https://external.test/search/', '/app/site/hosting/scriptlet.nl', 'javascript:alert(1)'])('never delegates to an unapproved destination: %s', action => {
    const form = document.createElement('form'); form.method = 'get'; form.action = action;
    form.innerHTML = '<input type="search" name="q">'; document.body.append(form);
    expect(buildHelpSearchUrl(document, 'example')).toBeUndefined();
    form.action = '/search/'; form.method = 'post';
    expect(buildHelpSearchUrl(document, 'example')).toBeUndefined();
  });
});
