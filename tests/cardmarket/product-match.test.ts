import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cardmarketSearchName,
  cardmarketSearchQuery,
  cleanSetName,
  collectorNumberFromName,
  normalizeCardmarketProductUrl,
  parseProductHref,
  parseProductTitle,
  pickProductCandidate,
  sameCollectorNumber,
  variantNotes,
  type ProductCandidate,
} from '../../src/lib/cardmarket-browser/product-match';
import {
  assertSingleCardmarketGameForLines,
  cardmarketGameSlugFor,
} from '../../src/lib/cardmarket-browser/cardmarket-game';

const link = (set: string, card: string, text: string, rowText?: string): ProductCandidate => ({
  href: `/en/Pokemon/Products/Singles/${set}/${card}`,
  text,
  rowText,
});

describe('cardmarket product matching', () => {
  it('parses product links and ignores expansion links', () => {
    assert.deepEqual(parseProductHref('/en/Magic/Products/Singles/Alpha/Lightning-Bolt?x=1'), {
      setSlug: 'Alpha',
      cardSlug: 'Lightning-Bolt',
    });
    assert.deepEqual(parseProductHref('/en/Magic/Products/Singles/Alpha'), {
      setSlug: 'Alpha',
      cardSlug: null,
    });
    assert.equal(parseProductHref('/en/Magic/Expansions/Alpha'), null);
  });

  it('picks the printing from the ordered set, not the first search hit', () => {
    const candidates = [
      link('Base-Set', 'Charizard', 'Charizard'),
      link('Obsidian-Flames', 'Charizard-ex-V1-OBF125', 'Charizard ex (V.1)'),
      link('151', 'Charizard-ex-V1-MEW006', 'Charizard ex (V.1)'),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: 'Charizard ex',
      setName: 'Obsidian Flames',
      setCode: 'OBF',
      collectorNumber: '125',
    });
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.href, candidates[1]!.href);
    assert.equal(match.ok && match.matchedBy, 'set+number');
  });

  it('uses the collector number to choose between versions in the same set', () => {
    const candidates = [
      link('Obsidian-Flames', 'Charizard-ex-V1-OBF125', 'Charizard ex (V.1)'),
      link('Obsidian-Flames', 'Charizard-ex-V2-OBF215', 'Charizard ex (V.2)'),
      link('Obsidian-Flames', 'Charizard-ex-V3-OBF223', 'Charizard ex (V.3)'),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: 'Charizard ex',
      setName: 'Obsidian Flames',
      collectorNumber: '215/197',
    });
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.href, candidates[1]!.href);
  });

  it('does not mistake the version label (V.1) for collector number 1', () => {
    const candidates = [
      link('Some-Set', 'Pikachu-V1-SET025', 'Pikachu (V.1)'),
      link('Some-Set', 'Pikachu-V2-SET001', 'Pikachu (V.2)'),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: 'Pikachu',
      setName: 'Some Set',
      collectorNumber: '1',
    });
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.href, candidates[1]!.href);
  });

  it('refuses to guess between versions when the number does not decide', () => {
    const candidates = [
      link('Obsidian-Flames', 'Charizard-ex-V1-OBF125', 'Charizard ex (V.1)'),
      link('Obsidian-Flames', 'Charizard-ex-V2-OBF215', 'Charizard ex (V.2)'),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: 'Charizard ex',
      setName: 'Obsidian Flames',
    });
    assert.equal(match.ok, false);
    assert.equal(!match.ok && match.kind, 'ambiguous');
    assert.match(!match.ok ? match.reason : '', /product URL/);
  });

  it('does not buy Professor\'s Research from another set when the order says Deck Exclusives', () => {
    const candidates = [
      link(
        'Journey-Together',
        'Professors-Research-Professor-Sada-JTG155',
        "Professor's Research (JTG 155)"
      ),
      link(
        'Prismatic-Evolutions',
        'Professors-Research-Professor-Oak-PRE122',
        "Professor's Research (PRE 122)"
      ),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: "Professor's Research [Professor Sada] - 189/198 (Non-Holo)",
      setName: 'Deck Exclusives',
      collectorNumber: '189',
    });
    assert.equal(match.ok, false);
  });

  it('does not treat Solemn Simulacrum #253 as Cardmarket #262', () => {
    assert.equal(sameCollectorNumber('253', '262'), false);
    assert.equal(sameCollectorNumber('262', '262'), true);
  });

  it('fails instead of buying from another set', () => {
    const match = pickProductCandidate(
      [link('Base-Set', 'Charizard', 'Charizard'), link('Celebrations', 'Charizard', 'Charizard')],
      { cardName: 'Charizard', setName: 'Evolutions', setCode: 'EVO' }
    );
    assert.equal(match.ok, false);
    assert.equal(!match.ok && match.kind, 'no-set');
    assert.match(!match.ok ? match.reason : '', /Base-Set\/Charizard/);
  });

  it('does not accept a different card whose name merely contains the wanted name', () => {
    const match = pickProductCandidate(
      [
        link('Base-Set', 'Dark-Charizard', 'Dark Charizard'),
        link('Base-Set', 'Charizard', 'Charizard'),
      ],
      { cardName: 'Charizard', setName: 'Base Set' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.text, 'Charizard');
  });

  it('accepts an approximate set name but says so', () => {
    const match = pickProductCandidate(
      [
        link('Scarlet-Violet-Obsidian-Flames', 'Charizard-ex-V1', 'Charizard ex (V.1)'),
        link('Base-Set', 'Charizard-ex', 'Charizard ex'),
      ],
      { cardName: 'Charizard ex', setName: 'Obsidian Flames' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.matchedBy, 'set-approx');
  });

  it('matches the set by its code shown on the result row', () => {
    const match = pickProductCandidate(
      [
        link('Some-Long-Marketing-Name', 'Luffy', 'Monkey.D.Luffy', 'Monkey.D.Luffy OP01 Leader'),
        link('Another-Set', 'Luffy', 'Monkey.D.Luffy', 'Monkey.D.Luffy OP05 Leader'),
      ],
      { cardName: 'Monkey.D.Luffy', setName: 'Romance Dawn', setCode: 'OP01' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.rowText, 'Monkey.D.Luffy OP01 Leader');
  });

  it('old order lines without a set: only a single result is accepted', () => {
    const one = pickProductCandidate([link('Alpha', 'Black-Lotus', 'Black Lotus')], {
      cardName: 'Black Lotus',
    });
    assert.ok(one.ok);
    assert.equal(one.ok && one.matchedBy, 'only-result');

    const many = pickProductCandidate(
      [link('Alpha', 'Black-Lotus', 'Black Lotus'), link('Beta', 'Black-Lotus', 'Black Lotus')],
      { cardName: 'Black Lotus' }
    );
    assert.equal(many.ok, false);
  });

  it('reports an empty search', () => {
    const match = pickProductCandidate([], { cardName: 'Nonexistent', setName: 'X' });
    assert.equal(match.ok, false);
    assert.equal(!match.ok && match.kind, 'no-products');
  });

  it('handles apostrophes, accents and commas in names', () => {
    const match = pickProductCandidate(
      [
        {
          href: '/en/Magic/Products/Singles/Urzas-Saga/Gaeas-Cradle',
          text: "Gaea's Cradle",
        },
      ],
      { cardName: 'Gaea’s Cradle', setName: "Urza's Saga" }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.matchedBy, 'set');
  });

  it('cleans Pullforge (TCGplayer-style) names for the Cardmarket search', () => {
    assert.equal(cardmarketSearchName('Esper Sentinel (Showcase)'), 'Esper Sentinel');
    assert.equal(cardmarketSearchName('Mewtwo ex - 157/128'), 'Mewtwo ex');
    assert.equal(
      cardmarketSearchName("Professor's Research [Professor Sada] - 189/198 (Non-Holo)"),
      "Professor's Research"
    );
    assert.equal(cardmarketSearchName('Ancient Tomb (0001) (Borderless)'), 'Ancient Tomb');
    assert.equal(cardmarketSearchName('Rayquaza VMAX'), 'Rayquaza VMAX');
    // Flesh and Blood: the pitch colour is part of the card's name, but not typed into the search.
    assert.equal(cardmarketSearchName('Beckoning Hunger (Yellow)'), 'Beckoning Hunger (Yellow)');
    assert.equal(cardmarketSearchQuery('Beckoning Hunger (Yellow)'), 'Beckoning Hunger');
    assert.equal(cardmarketSearchQuery('Pikachu - 58/102 (Celebrations Metal Card)'), 'Pikachu');
  });

  it('reads version notes, numbers and set codes out of Pullforge names', () => {
    assert.deepEqual(variantNotes('Ancient Tomb (0001) (Borderless)'), ['Borderless']);
    assert.deepEqual(variantNotes('Beckoning Hunger (Yellow)'), []);
    assert.deepEqual(variantNotes('Smothering Tithe'), []);
    assert.equal(collectorNumberFromName('Mewtwo ex - 157/128'), '157/128');
    assert.equal(collectorNumberFromName('Ancient Tomb (0001) (Borderless)'), '0001');
    assert.equal(collectorNumberFromName('Sol Ring'), null);
    assert.equal(cleanSetName('SWSH06: Chilling Reign'), 'Chilling Reign');
    assert.equal(cleanSetName('ME: 30th Celebration'), '30th Celebration');
    assert.equal(
      cleanSetName('Commander: Duskmourn: House of Horror'),
      'Commander: Duskmourn: House of Horror'
    );
  });

  it('matches a set whose Pullforge name carries a set-code prefix and a long slug as code', () => {
    const match = pickProductCandidate(
      [
        link('Evolving-Skies', 'Umbreon-VMAX-V1-EVS095', 'Umbreon VMAX (V.1)'),
        link('Evolving-Skies', 'Umbreon-VMAX-V2-EVS215', 'Umbreon VMAX (V.2)'),
        link('Brilliant-Stars', 'Umbreon-VMAX-BRSTG23', 'Umbreon VMAX'),
      ],
      {
        cardName: 'Umbreon VMAX',
        setName: 'SWSH07: Evolving Skies',
        setCode: 'swsh07-evolving-skies-pokemon',
        collectorNumber: '095/203',
      }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.text, 'Umbreon VMAX (V.1)');
    assert.equal(match.ok && match.matchedBy, 'set+number');
  });

  it('a special version is only bought when the collector number confirms it', () => {
    const candidates = [
      link('Chilling-Reign', 'Ice-Rider-Calyrex-VMAX-V1-CRE046', 'Ice Rider Calyrex VMAX (V.1)'),
      link('Chilling-Reign', 'Ice-Rider-Calyrex-VMAX-V2-CRE202', 'Ice Rider Calyrex VMAX (V.2)'),
      link('Chilling-Reign', 'Ice-Rider-Calyrex-VMAX-V3-CRE203', 'Ice Rider Calyrex VMAX (V.3)'),
    ];
    const match = pickProductCandidate(candidates, {
      cardName: 'Ice Rider Calyrex VMAX (Alternate Art Secret)',
      setName: 'SWSH06: Chilling Reign',
      collectorNumber: '203/198',
    });
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.href, candidates[2]!.href);
  });

  it('refuses the regular printing when a special version was ordered and nothing confirms it', () => {
    const match = pickProductCandidate(
      [
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2/Esper-Sentinel',
          text: 'Esper Sentinel',
        },
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2-Extras/Esper-Sentinel-V1',
          text: 'Esper Sentinel (V.1)',
        },
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2-Extras/Esper-Sentinel-V2',
          text: 'Esper Sentinel (V.2)',
        },
      ],
      { cardName: 'Esper Sentinel (Showcase)', setName: 'Modern Horizons 2', collectorNumber: '328' }
    );
    assert.equal(match.ok, false);
    assert.equal(!match.ok && match.kind, 'ambiguous');
    assert.match(!match.ok ? match.reason : '', /special version \(Showcase\)/);
    // …but it names the products whose page can settle it by its collector number.
    assert.equal(!match.ok && match.checkOnPage.length, 3);
  });

  describe('real Cardmarket search results (live site, Dec 2026)', () => {
    const tile = (game: string, path: string, text: string, expansion: string): ProductCandidate => ({
      href: `/en/${game}/Products/Singles/${path}`,
      text,
      expansion,
    });
    // Search "Charizard ex": other cards are mixed in and one link slug disagrees with its title.
    const charizard = [
      tile('Pokemon', 'Phantasmal-Flames/Mega-Charizard-X-ex-V1-PFL013', 'Mega Charizard X ex (PFL 013)', 'Phantasmal Flames'),
      tile('Pokemon', 'Crown-Zenith/Radiant-Charizard-CRZ020', 'Radiant Charizard (CRZ 020)', 'Crown Zenith'),
      tile('Pokemon', '151/Charizard-ex-V1-MEW006', 'Charizard ex (MEW 006)', '151'),
      tile('Pokemon', 'Obsidian-Flames/Charizard-ex-V1-OBF125', 'Charizard ex (OBF 125)', 'Obsidian Flames'),
      tile('Pokemon', 'Obsidian-Flames/Charizard-ex-V3-OBF223', 'Charizard ex (OBF 223)', 'Obsidian Flames'),
      tile('Pokemon', 'Obsidian-Flames/Charizard-ex-V4-OBF228', 'Charizard ex (OBF 228)', 'Obsidian Flames'),
      tile('Pokemon', 'Obsidian-Flames/Charizard-ex-V2-OBF214', 'Charizard ex (OBF 215)', 'Obsidian Flames'),
      tile('Pokemon', 'Pokemon-Card-151/Charizard-ex-V1-sv2a006', 'Charizard ex (sv2a 006)', 'Pokémon Card 151'),
      tile('Pokemon', 'SWSH-Black-Star-Promos/Charizard-VSTAR-SWSH262', 'Charizard VSTAR (SWSH 262)', 'SWSH Black Star Promos'),
    ];
    // Search "Esper Sentinel": six printings, all with the same title and no number.
    const esper = [
      tile('Magic', 'Modern-Horizons-2/Esper-Sentinel', 'Esper Sentinel', 'Modern Horizons 2'),
      tile('Magic', 'Modern-Horizons-2-Extras/Esper-Sentinel', 'Esper Sentinel', 'Modern Horizons 2: Extras'),
      tile('Magic', 'Modern-Horizons-3-Retro-Frame-Cards/Esper-Sentinel', 'Esper Sentinel', 'Modern Horizons 3: Retro Frame Cards'),
      tile('Magic', 'The-List/Esper-Sentinel', 'Esper Sentinel', 'The List'),
      tile('Magic', 'Modern-Horizons-2-Promos/Esper-Sentinel', 'Esper Sentinel', 'Modern Horizons 2: Promos'),
      tile('Magic', 'Secret-Lair-Commander-Deck-Odds-and-Ends/Esper-Sentinel', 'Esper Sentinel', 'Secret Lair Commander Deck: Odds and Ends'),
    ];

    it('reads name, set code and number out of a Pokémon title', () => {
      assert.deepEqual(parseProductTitle('Charizard ex (OBF 125)From 1,99 €'), {
        title: 'Charizard ex (OBF 125)',
        name: 'Charizard ex',
        setCode: 'OBF',
        number: '125',
      });
      assert.equal(parseProductTitle('Mega Charizard X ex (m2a 223)').number, '223');
      assert.equal(parseProductTitle('Esper Sentinel').number, null);
      assert.equal(parseProductTitle('Lightning Bolt (V.1)').number, null);
    });

    it('compares collector numbers across formats', () => {
      assert.ok(sameCollectorNumber('095/203', '95'));
      assert.ok(sameCollectorNumber('0001', '1'));
      assert.ok(sameCollectorNumber('TG20/TG30', 'TG20'));
      assert.ok(sameCollectorNumber('SWSH262', '262', 'SWSH'));
      assert.equal(sameCollectorNumber('125', '215'), false);
      assert.equal(sameCollectorNumber('12', '112'), false);
    });

    it('picks the Pokémon printing by the number in the title', () => {
      const match = pickProductCandidate(charizard, {
        cardName: 'Charizard ex',
        setName: 'SV03: Obsidian Flames',
        setCode: 'sv03-obsidian-flames-pokemon',
        collectorNumber: '125/197',
      });
      assert.ok(match.ok);
      assert.equal(match.ok && match.candidate.text, 'Charizard ex (OBF 125)');
      assert.equal(match.ok && match.matchedBy, 'set+number');
      assert.equal(match.ok && match.numberConfirmed, true);
    });

    it('trusts the number in the title over the link slug', () => {
      const match = pickProductCandidate(charizard, {
        cardName: 'Charizard ex',
        setName: 'Obsidian Flames',
        collectorNumber: '215/197',
      });
      assert.ok(match.ok);
      assert.equal(match.ok && match.candidate.href, '/en/Pokemon/Products/Singles/Obsidian-Flames/Charizard-ex-V2-OBF214');
      // …and number 214 is not sold as that product just because its slug says so.
      const other = pickProductCandidate(charizard, {
        cardName: 'Charizard ex',
        setName: 'Obsidian Flames',
        collectorNumber: '214/197',
      });
      assert.equal(other.ok, false);
    });

    it('keeps looking (next result page) when the set is there but the number is not', () => {
      const match = pickProductCandidate(charizard, {
        cardName: 'Charizard ex',
        setName: 'Obsidian Flames',
        collectorNumber: '199/197',
      });
      assert.equal(match.ok, false);
      assert.equal(!match.ok && match.kind, 'no-set');
    });

    it('does not take the Japanese "Pokémon Card 151" for the English "151"', () => {
      const match = pickProductCandidate(charizard, {
        cardName: 'Charizard ex',
        setName: 'SV: Scarlet & Violet 151',
        collectorNumber: '006/165',
      });
      assert.ok(match.ok);
      assert.equal(match.ok && match.candidate.expansion, '151');
    });

    it('Magic regular printing: exact set, number still to be confirmed on the product page', () => {
      const match = pickProductCandidate(esper, {
        cardName: 'Esper Sentinel',
        setName: 'Modern Horizons 2',
        collectorNumber: '12',
      });
      assert.ok(match.ok);
      assert.equal(match.ok && match.candidate.expansion, 'Modern Horizons 2');
      assert.equal(match.ok && match.matchedBy, 'set');
      assert.equal(match.ok && match.numberConfirmed, false);
      // The sister sets are the fallback when the product page shows another number.
      assert.deepEqual(
        match.ok && match.alternatives.map((c) => c.expansion),
        ['Modern Horizons 2: Extras', 'Modern Horizons 2: Promos']
      );
    });

    it('Magic special version: offers the fitting sets for the product-page number check', () => {
      const match = pickProductCandidate(esper, {
        cardName: 'Esper Sentinel (Showcase)',
        setName: 'Modern Horizons 2',
        collectorNumber: '328',
      });
      assert.equal(match.ok, false);
      assert.deepEqual(
        !match.ok && match.checkOnPage.map((c) => c.expansion),
        ['Modern Horizons 2', 'Modern Horizons 2: Extras', 'Modern Horizons 2: Promos']
      );
    });

    it('Magic special version without a collector number cannot be checked', () => {
      const match = pickProductCandidate(esper, {
        cardName: 'Esper Sentinel (Showcase)',
        setName: 'Modern Horizons 2',
      });
      assert.equal(match.ok, false);
      assert.equal(!match.ok && match.checkOnPage.length, 0);
    });
  });

  it('a special version in a sister set is found through the number column of the result row', () => {
    const match = pickProductCandidate(
      [
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2/Esper-Sentinel',
          text: 'Esper Sentinel',
          number: '12',
        },
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2-Extras/Esper-Sentinel-V1',
          text: 'Esper Sentinel (V.1)',
          number: '328',
        },
        {
          href: '/en/Magic/Products/Singles/Modern-Horizons-2-Extras/Esper-Sentinel-V2',
          text: 'Esper Sentinel (V.2)',
          number: '383',
        },
      ],
      { cardName: 'Esper Sentinel (Showcase)', setName: 'Modern Horizons 2', collectorNumber: '328' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.text, 'Esper Sentinel (V.1)');
    assert.equal(match.ok && match.matchedBy, 'set-approx');
  });

  it('prices or stock counts on a row are never taken for the collector number', () => {
    const match = pickProductCandidate(
      [
        link('Some-Set', 'Pikachu-V1', 'Pikachu (V.1)', 'Pikachu (V.1) 25 available from 1,00 €'),
        link('Some-Set', 'Pikachu-V2', 'Pikachu (V.2)', 'Pikachu (V.2) 3 available from 25,00 €'),
      ],
      { cardName: 'Pikachu', setName: 'Some Set', collectorNumber: '25' }
    );
    assert.equal(match.ok, false);
    assert.equal(!match.ok && match.kind, 'ambiguous');
  });

  it('keeps Flesh and Blood pitch colours apart', () => {
    const fab = (card: string, text: string): ProductCandidate => ({
      href: `/en/FleshAndBlood/Products/Singles/Monarch/${card}`,
      text,
    });
    const match = pickProductCandidate(
      [
        fab('Beckoning-Hunger-Red', 'Beckoning Hunger (Red)'),
        fab('Beckoning-Hunger-Yellow', 'Beckoning Hunger (Yellow)'),
        fab('Beckoning-Hunger-Blue', 'Beckoning Hunger (Blue)'),
      ],
      { cardName: 'Beckoning Hunger (Yellow)', setName: 'Monarch' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.text, 'Beckoning Hunger (Yellow)');
  });

  it('a number inside the card name is not a collector number', () => {
    const match = pickProductCandidate(
      [
        link('Lost-Origin', 'Porygon2-V1-LOR141', 'Porygon2 (V.1)'),
        link('Lost-Origin', 'Porygon2-V2-LOR002', 'Porygon2 (V.2)'),
      ],
      { cardName: 'Porygon2', setName: 'Lost Origin', collectorNumber: '2' }
    );
    assert.ok(match.ok);
    assert.equal(match.ok && match.candidate.text, 'Porygon2 (V.2)');
  });

  it('validates admin product URLs', () => {
    assert.equal(
      normalizeCardmarketProductUrl(
        ' https://www.cardmarket.com/en/Pokemon/Products/Singles/Obsidian-Flames/Charizard-ex-V1-OBF125?language=1 '
      ),
      'https://www.cardmarket.com/en/Pokemon/Products/Singles/Obsidian-Flames/Charizard-ex-V1-OBF125'
    );
    assert.equal(normalizeCardmarketProductUrl('https://www.cardmarket.com/en/Pokemon/Products/Singles/Obsidian-Flames'), null);
    assert.equal(normalizeCardmarketProductUrl('https://evil.example/en/Pokemon/Products/Singles/A/B'), null);
    assert.equal(normalizeCardmarketProductUrl('https://www.cardmarket.com.evil.example/en/Pokemon/Products/Singles/A/B'), null);
    assert.equal(normalizeCardmarketProductUrl('javascript:alert(1)'), null);
  });
});

describe('cardmarket game per order line', () => {
  it('uses the stored game instead of guessing Magic', () => {
    assert.equal(cardmarketGameSlugFor('POKEMON', 'Charizard ex'), 'Pokemon');
    assert.equal(cardmarketGameSlugFor('ONE_PIECE', 'Monkey.D.Luffy'), 'OnePiece');
    assert.equal(cardmarketGameSlugFor('YUGIOH', 'Dark Magician'), 'YuGiOh');
    assert.equal(cardmarketGameSlugFor('LORCANA', 'Elsa'), 'Lorcana');
    assert.equal(cardmarketGameSlugFor('MAGIC_THE_GATHERING', 'Lightning Bolt'), 'Magic');
  });

  it('falls back to the name only for old lines without a game', () => {
    assert.equal(cardmarketGameSlugFor(null, 'Lightning Bolt'), 'Magic');
    assert.equal(cardmarketGameSlugFor(null, 'Command and Conquer (Red)'), 'FleshAndBlood');
  });

  it('an admin product URL decides the game for an old line', () => {
    assert.equal(
      cardmarketGameSlugFor(null, 'Charizard', 'https://www.cardmarket.com/en/Pokemon/Products/Singles/Base-Set/Charizard'),
      'Pokemon'
    );
  });

  it('rejects an order that mixes games', () => {
    assert.throws(
      () =>
        assertSingleCardmarketGameForLines([
          { cardName: 'Charizard', sourceGame: 'POKEMON' },
          { cardName: 'Lightning Bolt', sourceGame: 'MAGIC_THE_GATHERING' },
        ]),
      /mixes different Cardmarket games/
    );
  });
});
