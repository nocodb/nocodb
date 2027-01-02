export const allowedDecimalRegex = /[-0123456789.]/g;
export const extractDecimalFromString = (value: string) => {
  const extractedArrFromRegex = value.match(allowedDecimalRegex);
  if (!extractedArrFromRegex || extractedArrFromRegex.length === 0) return '';
  let dotExists = false;
  const isMinus = extractedArrFromRegex[0] === '-';
  const extractedValueFromRegex = extractedArrFromRegex
    .filter((k) => {
      if (k === '.' && dotExists) {
        return false;
      } else if (k === '.') {
        dotExists = true;
      } else if (k === '-') {
        return false;
      }
      return true;
    })
    .join('');
  return (isMinus ? '-' : '') + extractedValueFromRegex;
};

export const composeNewDecimalValue = (props: {
  selectionStart?: number | null;
  selectionEnd?: number | null;
  lastValue: string;
  newValue: string;
}) => {
  return extractDecimalFromString(
    [
      props.lastValue.substring(0, props.selectionStart ?? 0),
      props.newValue,
      props.lastValue.substring(
        props.selectionEnd ?? props.selectionStart ?? 0
      ),
    ].join('')
  );
};

export const isNumberRound = (a: number) => {
  return a - Math.floor(a) === 0;
};

// 0.001 -> 3, 1e-7 -> 7, 12 -> 0
const decimalPlaces = (a: number) => {
  const [mantissa, exponent] = String(a).toLowerCase().split('e');
  const fraction = mantissa.split('.')[1]?.length ?? 0;
  // toFixed accepts at most 100
  return Math.min(Math.max(0, fraction - Number(exponent ?? 0)), 100);
};

// a sum or difference has no more decimal places than its operands,
// so rounding to them only removes floating point noise (12.35 - 12.345 = 0.004999...)
export const floatAddDumb = (a: number, b: number) => {
  return Number((a + b).toFixed(Math.max(decimalPlaces(a), decimalPlaces(b))));
};
export const floatSubDumb = (a: number, b: number) => {
  return Number((a - b).toFixed(Math.max(decimalPlaces(a), decimalPlaces(b))));
};
export const floatMultDumb = (a: number, b: number) => {
  return Math.round(a * b * 100) / 100;
};
// a quotient can repeat forever (1 / 3), so keep 15 significant digits instead
export const floatDivDumb = (a: number, b: number) => {
  return Number((a / b).toPrecision(15));
};
