import { expect, test } from 'vitest';
import { availableFacts } from '@/edit/facts';
import { placeCard } from '@/ui/tour/place';
import { tourSteps } from '@/ui/tour/steps';

test('five stops in order', () => {
  expect(tourSteps({ id: 'I1', isHome: true }).map((s) => s.id)).toEqual(['home', 'add', 'facts', 'approval', 'password']);
  expect(tourSteps({ id: 'I1', isHome: true })[0]).toMatchObject({ target: '[data-person="I1"]', title: 'This is you' });
  expect(tourSteps({ id: 'I1', isHome: false })[0].title).toBe('Your tree');
});
test('every fact named in the tour can be added to a person', () => {
  const offered = availableFacts(false).map(([, label]) => label);
  for (const label of ['Birth', 'Death', 'Occupation', 'Education', 'Residence']) expect(offered).toContain(label);
});

const desk = { width: 1200, height: 800 }, card = { width: 300, height: 160 };
const at = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height });
test('the card sits next to its target and stays on screen', () => {
  expect(placeCard(null, card, desk)).toEqual({ left: 450, top: 320 });
  expect(placeCard(at(100, 50), card, desk)).toEqual({ left: 100, top: 102 });        // below
  expect(placeCard(at(100, 700), card, desk)).toEqual({ left: 100, top: 528 });       // above
  expect(placeCard(at(1150, 50, 40), card, desk)).toEqual({ left: 888, top: 102 });   // kept on screen
  expect(placeCard(at(900, 0, 300, 800), card, desk)).toEqual({ left: 588, top: 12 }); // beside
  expect(placeCard(at(16, 600, 100, 44), { width: 351, height: 180 }, { width: 375, height: 667 })).toEqual({ left: 12, top: 408 });
});
