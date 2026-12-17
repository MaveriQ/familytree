/** Every standard event and attribute, in both GEDCOM versions. The editor's catalogue for "Add a fact" (Plan 4). */
export const FACT_LABELS: Record<string, string> = {
  BIRT: 'Birth', CHR: 'Christening', DEAT: 'Death', BURI: 'Burial', CREM: 'Cremation', ADOP: 'Adoption', BAPM: 'Baptism',
  BARM: 'Bar mitzvah', BASM: 'Bas mitzvah', BLES: 'Blessing', CHRA: 'Adult christening', CONF: 'Confirmation',
  FCOM: 'First communion', ORDN: 'Ordination', NATU: 'Naturalization', EMIG: 'Emigration', IMMI: 'Immigration',
  CENS: 'Census', PROB: 'Probate', WILL: 'Will', GRAD: 'Graduation', RETI: 'Retirement',
  CAST: 'Caste', DSCR: 'Physical description', EDUC: 'Education', IDNO: 'National ID number', NATI: 'Nationality',
  NCHI: 'Number of children', NMR: 'Number of marriages', OCCU: 'Occupation', PROP: 'Property', RELI: 'Religion',
  RESI: 'Residence', SSN: 'Social security number', TITL: 'Title', FACT: 'Fact', EVEN: 'Event',
  MARR: 'Marriage', DIV: 'Divorce', ANUL: 'Annulment', ENGA: 'Engagement', DIVF: 'Divorce filed',
  MARB: 'Marriage banns', MARC: 'Marriage contract', MARL: 'Marriage licence', MARS: 'Marriage settlement',
};
export const FACT_TAGS = Object.keys(FACT_LABELS);

const OTHER_LABELS: Record<string, string> = {
  NAME: 'Name', SEX: 'Sex', NOTE: 'Note', SNOTE: 'Note', SOUR: 'Source', OBJE: 'Photo or file',
  CHAN: 'Last changed in the other program', FAMC: 'Parents', FAMS: 'Partner', ASSO: 'Associated person', NO: 'Did not happen',
};
export const OTHER = 'Other information from the file';
export const labelOf = (tag: string): string => FACT_LABELS[tag] ?? OTHER_LABELS[tag] ?? OTHER;
