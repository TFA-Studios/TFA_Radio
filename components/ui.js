// One shared look for the staff screens. Buttons, fields, headings and links
// used to be styled card by card, so the same kind of control came out in a
// dozen sizes. Everything here is plain style objects, so any card can use it.
//
//   Buttons   primary (black, the one main action of a block), secondary
//             (outlined), small (outlined, for actions inside a row).
//   Fields    one height, one text size, one radius.
//   Headings  SECTION_TITLE for a card section, SUB_LABEL for a label above a
//             field or a smaller block inside a section.
//   Links     one underlined style.

export const UI = {
  border: '#D8D4C8',
  divider: '#ECE9DF',
  text: '#1D1D1D',
  muted: '#6B675D',
  radius: 8,
  // Space between sections inside one card, and between cards.
  sectionGap: 20,
  cardGap: 20,
};

const BTN_BASE = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  boxSizing: 'border-box', height: 34, padding: '0 14px', borderRadius: UI.radius,
  fontSize: 13, fontWeight: 600, lineHeight: 1, whiteSpace: 'nowrap', cursor: 'pointer', flex: 'none',
  fontFamily: 'inherit',
};

export const BTN_PRIMARY = { ...BTN_BASE, border: '1px solid ' + UI.text, background: UI.text, color: '#FFFFFF' };
export const BTN_SECONDARY = { ...BTN_BASE, border: '1px solid ' + UI.border, background: '#FFFFFF', color: UI.text };
// For actions that sit inside a row next to a name or a title.
export const BTN_SMALL = { ...BTN_SECONDARY, height: 28, padding: '0 10px', fontSize: 12 };

export const BTN_PRIMARY_SMALL = { ...BTN_PRIMARY, height: 28, padding: '0 10px', fontSize: 12 };

// Disabled state, the same everywhere.
export const disabledOf = (style, off) => (off ? { ...style, opacity: 0.5, cursor: 'not-allowed' } : style);

export const INPUT = {
  boxSizing: 'border-box', width: '100%', height: 34, padding: '0 11px', borderRadius: UI.radius,
  border: '1px solid ' + UI.border, background: '#FFFFFF', color: UI.text, fontSize: 13, lineHeight: 1.4, fontFamily: 'inherit',
};
export const TEXTAREA = { ...INPUT, height: 'auto', padding: '8px 11px', lineHeight: 1.5, resize: 'vertical' };

// A card section title, e.g. "STEM" or "MUZIEK".
export const SECTION_TITLE = {
  fontSize: 12, fontWeight: 500, color: UI.muted, textTransform: 'uppercase', letterSpacing: '.06em',
  marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8,
};
// A label above a field, or a small block title inside a section.
export const SUB_LABEL = { fontSize: 12.5, fontWeight: 600, color: '#4A473F', marginBottom: 6 };
export const HELP_TEXT = { fontSize: 12, color: UI.muted, lineHeight: 1.5 };

export const LINK = {
  border: 0, background: 'none', padding: 0, fontFamily: 'inherit', cursor: 'pointer',
  fontSize: 12.5, fontWeight: 600, color: '#383209', textDecoration: 'underline', textUnderlineOffset: 2,
};

// A divider between two sections of one card.
export const SECTION_DIVIDER = { marginTop: UI.sectionGap, paddingTop: UI.sectionGap, borderTop: '1px solid ' + UI.divider };

// A filter pill (the only place a rounded pill is used).
export const PILL = {
  display: 'inline-flex', alignItems: 'center', boxSizing: 'border-box', height: 28, padding: '0 12px', borderRadius: 999,
  fontSize: 12.5, fontWeight: 500, lineHeight: 1, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: 'inherit',
  border: '1px solid ' + UI.border, background: '#FFFFFF', color: '#4A473F',
};
export const PILL_ON = { ...PILL, border: '1px solid ' + UI.text, background: UI.text, color: '#FFFFFF' };
