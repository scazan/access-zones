import fc from 'fast-check';
import {
  MAX_ZONE_NAME_LENGTH,
  RESERVED_ZONE_NAMES,
  createSafeObject,
  describeBitField,
  isValidBitField,
  isValidPermissionMask,
  isValidZoneName,
  safeBitField,
  validateAllowedPermissions,
  validateBitField,
  validatePermissionMask,
  validateZoneName,
} from '../core/validation';
import { AccessControlException } from '../types/errors';

const MAX = 0xffffffff;

const validBitField = fc.oneof(
  fc.integer({ min: 0, max: 31 }),
  fc.integer({ min: 0, max: MAX }),
  fc.constantFrom(0, 0x7fffffff, 0x80000000, MAX),
);

// Any number at all: valid values, values just outside the range, fractions and non-finite values.
const anyNumber = fc.oneof(
  validBitField,
  fc.integer({ min: -10, max: 40 }),
  fc.integer({ min: MAX - 5, max: MAX + 5 }),
  fc.maxSafeInteger(),
  fc.double(),
  fc.constantFrom(NaN, Infinity, -Infinity, -0, 0.5, Number.MAX_VALUE, Number.MIN_VALUE),
);

const reserved = fc.constantFrom(...RESERVED_ZONE_NAMES);

// Any string: ordinary names, reserved names, names around the length limit and names with underscores.
const anyZoneName = fc.oneof(
  fc.string(),
  fc.stringMatching(/^[a-z][a-z0-9_-]{0,20}$/),
  reserved,
  fc.integer({ min: MAX_ZONE_NAME_LENGTH - 2, max: MAX_ZONE_NAME_LENGTH + 2 }).map((n) => 'a'.repeat(n)),
  fc.string().map((s) => `_${s}`),
  fc.string().map((s) => `${s}_`),
  fc.constantFrom('', '_', '__', 'a_b'),
);

// Values that cannot be turned into a string: doing so throws a TypeError.
const unprintable = fc.constantFrom<unknown>(
  { toString: false },
  Object.create(null),
  Symbol('zone'),
);

const notAString = fc.oneof(
  fc.integer(),
  fc.boolean(),
  fc.constantFrom(null, undefined),
  fc.object(),
  fc.array(fc.string()),
  unprintable,
);

const notANumber = fc.oneof(
  fc.string(),
  fc.boolean(),
  fc.constantFrom(null, undefined),
  fc.object(),
  fc.bigInt(),
  unprintable,
);

/** The documented rule for a valid bitfield: an integer from 0 to 2^32 - 1. */
function bitFieldIsValid(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= MAX;
}

/** The reason a zone name is refused, or null when it is allowed. Rules are in documented order. */
function zoneNameProblem(name: string): RegExp | null {
  if (name.length === 0) return /Must not be empty/;
  if (name.length > MAX_ZONE_NAME_LENGTH) return /Must not exceed 128 characters/;
  if (RESERVED_ZONE_NAMES.has(name)) return /reserved property name/;
  if (name[0] === '_' || name[name.length - 1] === '_') return /Must not start or end with underscore/;
  return null;
}

/** Runs the function and returns what it threw, or null. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();
    return null;
  } catch (error) {
    return error;
  }
}

function expectInvalidPermission(error: unknown, message: RegExp): void {
  expect(error).toBeInstanceOf(AccessControlException);
  expect((error as AccessControlException).status).toBe('invalid_permission');
  expect((error as AccessControlException).message).toMatch(message);
}

describe('validation (property based)', () => {
  describe('bitfields', () => {
    it('accepts exactly the integers from 0 to 2^32 - 1', () => {
      fc.assert(
        fc.property(anyNumber, (n) => {
          expect(isValidBitField(n)).toBe(bitFieldIsValid(n));
          expect(isValidPermissionMask(n)).toBe(bitFieldIsValid(n));
        }),
      );
    });

    it('throws for an invalid bitfield with the reason, and never for a valid one', () => {
      fc.assert(
        fc.property(anyNumber, (n) => {
          const error = thrownBy(() => validateBitField(n, 'test value'));

          if (bitFieldIsValid(n)) {
            expect(error).toBeNull();
          } else if (!Number.isInteger(n)) {
            expectInvalidPermission(error, /^Invalid test value: .* Must be a finite integer\.$/);
          } else if (n < 0) {
            expectInvalidPermission(error, /^Invalid test value: .* Must be non-negative\.$/);
          } else {
            expectInvalidPermission(error, /^Invalid test value: .* Must not exceed 4294967295/);
          }
        }),
      );
    });

    it('throws for an invalid permission mask, and never for a valid one', () => {
      fc.assert(
        fc.property(anyNumber, (n) => {
          const error = thrownBy(() => validatePermissionMask(n));

          if (bitFieldIsValid(n)) {
            expect(error).toBeNull();
          } else {
            expectInvalidPermission(error, /^Invalid permission mask: /);
          }
        }),
      );
    });

    it('returns a valid number unchanged from safeBitField and throws for an invalid one', () => {
      fc.assert(
        fc.property(anyNumber, (n) => {
          if (bitFieldIsValid(n)) {
            expect(safeBitField(n)).toBe(n);
          } else {
            expect(() => safeBitField(n)).toThrow(AccessControlException);
          }
        }),
      );
    });

    it('refuses anything that is not a number in safeBitField', () => {
      fc.assert(
        fc.property(notANumber, (value) => {
          expectInvalidPermission(
            thrownBy(() => safeBitField(value, 'test input')),
            /^Invalid test input: expected number, got /,
          );
        }),
      );
    });

    it('refuses anything that is not a number as an invalid permission, naming its type', () => {
      fc.assert(
        fc.property(notANumber, (value) => {
          const n = value as unknown as number;
          const type = value === null ? 'null' : typeof value;

          expect(isValidBitField(n)).toBe(false);
          expectInvalidPermission(
            thrownBy(() => validateBitField(n, 'test value')),
            new RegExp(`^Invalid test value: \\(${type}\\)\\. Must be a finite integer\\.$`),
          );
          expectInvalidPermission(
            thrownBy(() => validatePermissionMask(n)),
            new RegExp(`^Invalid permission mask: \\(${type}\\)\\. `),
          );
        }),
      );
    });
  });

  describe('zone names', () => {
    it('accepts exactly the names that break no rule', () => {
      fc.assert(
        fc.property(anyZoneName, (name) => {
          expect(isValidZoneName(name)).toBe(zoneNameProblem(name) === null);
        }),
      );
    });

    it('throws for an invalid name with the reason, and never for a valid one', () => {
      fc.assert(
        fc.property(anyZoneName, (name) => {
          const problem = zoneNameProblem(name);
          const error = thrownBy(() => validateZoneName(name, 'test zone'));

          if (problem === null) {
            expect(error).toBeNull();
          } else {
            expectInvalidPermission(error, problem);
            expect((error as AccessControlException).message.startsWith('Invalid test zone: ')).toBe(true);
          }
        }),
      );
    });

    it('refuses anything that is not a string', () => {
      fc.assert(
        fc.property(notAString, (value) => {
          const name = value as unknown as string;

          const type = value === null ? 'null' : typeof value;

          expect(isValidZoneName(name)).toBe(false);
          expectInvalidPermission(
            thrownBy(() => validateZoneName(name)),
            new RegExp(`^Invalid zone name: \\(${type}\\)\\. Must be a string\\.$`),
          );
        }),
      );
    });

    it('lets every valid name be used as a key of a safe object without touching Object.prototype', () => {
      fc.assert(
        fc.property(anyZoneName, validBitField, (name, value) => {
          fc.pre(zoneNameProblem(name) === null);
          const safe = createSafeObject<Record<string, number>>();

          safe[name] = value;

          expect(Object.getPrototypeOf(safe)).toBeNull();
          expect(Object.keys(safe)).toEqual([name]);
          expect(safe[name]).toBe(value);
          expect(({} as Record<string, unknown>)[name]).toBeUndefined();
        }),
      );
    });
  });

  describe('describeBitField', () => {
    const NAMES: Array<[string, bigint]> = [
      ['ADMIN', 16n],
      ['CREATE', 8n],
      ['READ', 4n],
      ['UPDATE', 2n],
      ['DELETE', 1n],
    ];

    it('names each defined bit that is set and reports the other bits as one custom value', () => {
      fc.assert(
        fc.property(validBitField, (b) => {
          const expected = NAMES.filter(([, mask]) => (BigInt(b) & mask) !== 0n).map(([name]) => name);
          const custom = BigInt(b) & ~31n;
          if (custom !== 0n) {
            expected.push(`CUSTOM(${custom})`);
          }

          expect(describeBitField(b)).toBe(b === 0 ? 'No permissions' : expected.join(' | '));
        }),
      );
    });

    it('reports an invalid value as invalid without throwing', () => {
      fc.assert(
        fc.property(anyNumber, (n) => {
          fc.pre(!bitFieldIsValid(n));

          expect(describeBitField(n)).toBe(`Invalid bitfield: ${n}`);
        }),
      );
    });
  });

  describe('validateAllowedPermissions', () => {
    it('passes exactly when every requested bit is allowed', () => {
      fc.assert(
        fc.property(validBitField, validBitField, (requested, allowed) => {
          const disallowed = BigInt(requested) & ~BigInt(allowed);
          const error = thrownBy(() => validateAllowedPermissions(requested, allowed, 'test check'));

          if (disallowed === 0n) {
            expect(error).toBeNull();
          } else {
            expect(error).toBeInstanceOf(AccessControlException);
            expect((error as AccessControlException).status).toBe('forbidden');
            expect((error as AccessControlException).message).toContain(
              `Disallowed: ${describeBitField(Number(disallowed))}`,
            );
          }
        }),
      );
    });

    it('always passes for a subset of the allowed bits', () => {
      fc.assert(
        fc.property(validBitField, validBitField, (allowed, mask) => {
          const subset = Number(BigInt(allowed) & BigInt(mask));

          expect(() => validateAllowedPermissions(subset, allowed)).not.toThrow();
        }),
      );
    });

    it('refuses an invalid value on either side as an invalid permission', () => {
      fc.assert(
        fc.property(anyNumber, validBitField, (bad, good) => {
          fc.pre(!bitFieldIsValid(bad));

          expectInvalidPermission(thrownBy(() => validateAllowedPermissions(bad, good)), /bitfield/);
          expectInvalidPermission(thrownBy(() => validateAllowedPermissions(good, bad)), /allowed permissions/);
        }),
      );
    });
  });
});
