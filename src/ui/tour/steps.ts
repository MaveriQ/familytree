export interface TourStep {
  id: 'home' | 'add' | 'facts' | 'approval' | 'password' | 'skipped';
  /** CSS selector of what the stop points at. */
  target: string;
  title: string;
  body: string;
  /** The person panel's tab to open first, and whether the panel itself must be open (on a phone). */
  tab: 'add' | 'details' | null;
  panel: boolean;
}

/** The editor's tour of the tree page. `isHome` says whether `id` is the editor's own Home Person. */
export function tourSteps({ id, isHome }: { id: string; isHome: boolean }): TourStep[] {
  return [
    { id: 'home', target: `[data-person="${id}"]`, tab: null, panel: false,
      title: isHome ? 'This is you' : 'Your tree',
      body: isHome ? 'This is your Home Person. The tree starts here, and relationships are described from you. You can change it in Settings.'
        : 'The tree shows the family around the selected person. You can choose your Home Person in Settings.' },
    { id: 'add', target: '[data-tour="tab-add"]', tab: 'add', panel: true, title: 'Add relatives',
      body: 'Add a parent, sibling, spouse or child of whoever is selected. New relatives are saved straight away.' },
    { id: 'facts', target: '[data-tour="add-fact"]', tab: 'details', panel: true, title: 'Add facts',
      body: 'Record Birth, Death, Occupation, Education, Residence and more, plus names and notes. You can say where the information came from. Marriage and divorce are added from a couple\'s relationship details, under Family links.' },
    { id: 'approval', target: '[data-tour="nav-history"]', tab: null, panel: false, title: 'Changes that need approval',
      body: 'Changes to existing people may wait for the owner\'s approval, and the app tells you when one does. You can leave a note for the owner, and follow your requests under History → My submissions.' },
    { id: 'password', target: '[data-tour="account"]', tab: null, panel: false, title: 'Set a password',
      body: 'To skip the emailed code each time, open your account button and set a password under Manage account → Security.' },
  ];
}

/** Shown in place of the next stop when the tour is skipped, so it is not lost for good. */
export const SKIPPED: TourStep = {
  id: 'skipped', target: '[data-tour="account"]', tab: null, panel: false, title: 'Watch it any time',
  body: 'To see this walkthrough again, open your account button, choose Settings, then Show the tour again.',
};
