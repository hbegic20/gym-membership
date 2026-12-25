interface ThemedValue {
  light: string;
  dark: string;
}

interface NamedToken<Value> {
  name: string;
  value: Value;
}

interface TypeStyle {
  name: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: number;
  letterSpacing?: string;
}

export interface DesignTokens {
  color: { tokens: NamedToken<ThemedValue>[] };
  type: {
    families: Record<string, string>;
    groups: { family: string; styles: TypeStyle[] }[];
  };
  spacing: { tokens: NamedToken<string>[] };
  radius: { tokens: NamedToken<string>[] };
  shadow: { tokens: NamedToken<ThemedValue>[] };
  size: { tokens: NamedToken<string>[] };
}

const HEADER =
  '/* Generated from docs/design-system/tokens.json by `pnpm --filter @gym/ui tokens`. Do not edit. */';
const SPACING_STEP = '4px';

function block(selector: string, lines: string[]): string {
  return [`${selector} {`, ...lines.map((line) => `  ${line}`), '}'].join('\n');
}

function themed(tokens: NamedToken<ThemedValue>[], theme: keyof ThemedValue): string[] {
  return tokens.map((token) => `--${token.name}: ${token.value[theme]};`);
}

function spacingStep(tokens: NamedToken<string>[]): string {
  const steps = tokens.map((token) => {
    const step = Number(token.name.replace('space-', ''));
    return { step, pixels: Number.parseFloat(token.value) };
  });
  const base = Number.parseFloat(SPACING_STEP);
  const mismatch = steps.find(({ step, pixels }) => step * base !== pixels);
  if (mismatch) {
    throw new Error(`space-${mismatch.step} is not ${mismatch.step} × ${SPACING_STEP}`);
  }
  return SPACING_STEP;
}

function typeStyles(tokens: DesignTokens['type']): string[] {
  return tokens.groups.flatMap((group) =>
    group.styles.flatMap((style) => [
      `--text-${style.name}: ${style.fontSize};`,
      `--text-${style.name}--line-height: ${style.lineHeight};`,
      `--text-${style.name}--font-weight: ${style.fontWeight};`,
      ...(style.letterSpacing
        ? [`--text-${style.name}--letter-spacing: ${style.letterSpacing};`]
        : []),
    ]),
  );
}

export function renderTokensCss(tokens: DesignTokens): string {
  const themeColors = [...tokens.color.tokens, ...tokens.shadow.tokens];
  const theme = [
    ...tokens.color.tokens.map((token) => `--color-${token.name}: var(--${token.name});`),
    ...Object.keys(tokens.type.families).map(
      (family) => `--font-${family}: var(--font-${family}-face, ${tokens.type.families[family]});`,
    ),
    ...typeStyles(tokens.type),
    `--spacing: ${spacingStep(tokens.spacing.tokens)};`,
    ...tokens.radius.tokens.map((token) => `--${token.name}: ${token.value};`),
    ...tokens.shadow.tokens.map((token) => `--${token.name}: var(--${token.name});`),
    ...tokens.size.tokens.map((token) => `--size-${token.name}: ${token.value};`),
  ];
  return [
    HEADER,
    '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));',
    block(':root', ['color-scheme: light;', ...themed(themeColors, 'light')]),
    block('[data-theme="dark"]', ['color-scheme: dark;', ...themed(themeColors, 'dark')]),
    block('@theme inline', theme),
    '',
  ].join('\n\n');
}
