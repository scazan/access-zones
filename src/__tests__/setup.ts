import fc from 'fast-check';

// The default of 100 cases per property is too few for the properties that
// draw from fc.anything(), where the inputs that matter are rare.
fc.configureGlobal({ numRuns: 1000 });
