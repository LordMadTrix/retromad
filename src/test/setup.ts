// Test setup for Vitest
import '@testing-library/jest-dom';

// Extend Jest expect with toBeInTheDocument, etc.
// Mock window.matchMedia for React 18
global.matchMedia = global.matchMedia || jest.fn().mockImplementation((query) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: jest.fn(), // deprecated
  removeListener: jest.fn(),
  removeAllListeners: jest.fn(),
  addEventListener: jest.fn(),
  removeEventListener: jest.fn(),
  dispatchEvent: jest.fn(),
}));