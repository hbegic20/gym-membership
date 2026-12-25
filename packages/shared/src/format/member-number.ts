const MEMBER_NUMBER_PREFIX = 'MBR-';
const MEMBER_NUMBER_DIGITS = 4;

export function formatMemberNumber(memberNumber: number): string {
  if (!Number.isSafeInteger(memberNumber) || memberNumber < 1) {
    throw new RangeError(`A member number is a whole number from 1, got ${memberNumber}`);
  }
  return `${MEMBER_NUMBER_PREFIX}${String(memberNumber).padStart(MEMBER_NUMBER_DIGITS, '0')}`;
}
