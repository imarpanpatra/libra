import { describe, expect, it } from 'vitest';
import { isReuseSafe, normaliseLicence } from '../src/model/licence.ts';

describe('normaliseLicence', () => {
  it('parses Creative Commons code form, with and without punctuation', () => {
    for (const raw of ['CC BY-SA 4.0', 'cc-by-sa-4.0', 'CC BY SA 4.0']) {
      const licence = normaliseLicence(raw, true);
      expect(licence.spdx, raw).toBe('CC-BY-SA-4.0');
      expect(licence.commercialUse, raw).toBe(true);
    }
  });

  it('parses long-form Creative Commons prose', () => {
    const licence = normaliseLicence('Attribution-NonCommercial-ShareAlike 4.0 International', true);
    expect(licence.spdx).toBe('CC-BY-NC-SA-4.0');
    expect(licence.commercialUse).toBe(false);
    expect(licence.redistributable).toBe(true);
  });

  it('prefers the longest matching long form so clauses are not lost', () => {
    // "Attribution-NonCommercial" must not shorten to plain "Attribution".
    expect(normaliseLicence('Attribution-NonCommercial 4.0', true).spdx).toBe('CC-BY-NC-4.0');
  });

  it('treats NoDerivatives as redistributable but not modifiable', () => {
    const licence = normaliseLicence('CC BY-ND 4.0', true);
    expect(licence.spdx).toBe('CC-BY-ND-4.0');
    // ND restricts derivative works, not the act of sharing the original.
    expect(licence.redistributable).toBe(true);
  });

  it('defaults the version when a page omits it', () => {
    expect(normaliseLicence('CC BY', true).spdx).toBe('CC-BY-4.0');
  });

  it('recognises public domain and CC0 as distinct kinds', () => {
    expect(normaliseLicence('Public domain in the USA', true).kind).toBe('public-domain');
    expect(normaliseLicence('CC0 1.0', true).kind).toBe('spdx');
    expect(normaliseLicence('CC0 1.0', true).spdx).toBe('CC0-1.0');
  });

  it('refuses rather than guesses on unrecognised text', () => {
    const licence = normaliseLicence('Licensed under the Acme Community Terms', true);
    expect(licence.kind).toBe('unknown');
    expect(licence.redistributable).toBe(false);
  });

  it('reads "all rights reserved" as restrictive even beside a CC badge', () => {
    // Pages routinely print a CC badge for site furniture next to a
    // conventional copyright line. The restrictive reading is the safe one.
    const licence = normaliseLicence('© 2026 Acme. All rights reserved. CC BY 4.0 icons', true);
    expect(licence.redistributable).toBe(false);
  });

  it('rejects a Creative Commons string with no attribution clause', () => {
    // No such licence has existed since 4.0, so reading one means the
    // extraction is wrong.
    expect(normaliseLicence('CC NC 4.0', true).kind).toBe('unknown');
  });

  it('parses a Creative Commons deed URL, the form pages link rather than spell out', () => {
    // MIT OpenCourseWare states its licence as a link, not as prose.
    const licence = normaliseLicence('https://creativecommons.org/licenses/by-nc-sa/4.0/', true);
    expect(licence.spdx).toBe('CC-BY-NC-SA-4.0');
    expect(licence.commercialUse).toBe(false);
    expect(licence.redistributable).toBe(true);
  });

  it('parses the bare path fragment arXiv publishes', () => {
    expect(normaliseLicence('by/4.0', true).spdx).toBe('CC-BY-4.0');
    expect(normaliseLicence('by-nc-nd/4.0', true).spdx).toBe('CC-BY-NC-ND-4.0');
  });

  it('makes no reuse claim for the arXiv non-exclusive licence', () => {
    // The author licenses arXiv to distribute; a reader is granted nothing.
    const licence = normaliseLicence('nonexclusive-distrib/1.0', true);
    expect(licence.redistributable).toBe(false);
    expect(licence.label).toBe('arXiv non-exclusive licence');
  });

  it('reads the CC0 and public-domain deed URLs as public domain', () => {
    expect(normaliseLicence('https://creativecommons.org/publicdomain/zero/1.0/', true).kind).toBe(
      'public-domain',
    );
  });

  it('treats empty input as unknown, not as permissive', () => {
    const licence = normaliseLicence('   ', true);
    expect(licence.kind).toBe('unknown');
    expect(licence.redistributable).toBe(false);
    expect(licence.label).toBe('No licence stated');
  });
});

describe('isReuseSafe', () => {
  it('refuses the badge for a licence inherited from the site rather than the item', () => {
    const itemLevel = normaliseLicence('CC BY 4.0', true);
    const siteLevel = normaliseLicence('CC BY 4.0', false);
    expect(isReuseSafe(itemLevel)).toBe(true);
    expect(isReuseSafe(siteLevel)).toBe(false);
  });
});

describe('a version is never read out of surrounding prose', () => {
  it('does not take the licence version from a copyright year', () => {
    // PLOS prints exactly this on every article. The first digit in the string
    // belongs to "© 2012", and reading it as the version produced `CC-BY-2` —
    // not the wrong version but a non-existent SPDX identifier, invented from
    // a year, by the module whose rule is to refuse when in doubt.
    const plos =
      '© 2012 Maire et al. This is an open-access article distributed under the terms of the ' +
      'Creative Commons Attribution License, which permits unrestricted use, distribution, and ' +
      'reproduction in any medium, provided the original author and source are credited.';

    const licence = normaliseLicence(plos, true);

    expect(licence.spdx).toBe('CC-BY-4.0');
    expect(licence.redistributable).toBe(true);
  });

  it('still reads a version the prose actually states', () => {
    const licence = normaliseLicence('Creative Commons Attribution-ShareAlike 3.0 licence', true);
    expect(licence.spdx).toBe('CC-BY-SA-3.0');
  });
});
