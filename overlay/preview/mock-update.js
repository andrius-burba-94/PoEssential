// Mock bridge for the "Update available" window in the design preview.
window.poeUpdate = {
  info: async () => ({ version: "0.4.0", current: "0.3.7", notesUrl: "https://example.com" }),
  choose: async () => {},
  notes: async () => {},
};
