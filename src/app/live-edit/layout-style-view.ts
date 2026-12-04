import type { CSSProperties } from "react";
import type { BlockStyle, Sides } from "../../../shared/layout";
import { darker } from "../../../shared/contrast";
import { textLook, type TextKind } from "../../../shared/text-style";

// Four sides as a CSS shorthand. Padding and margin never outgrow a phone
// screen: each side is at most 8% of the viewport width (FLOW-430).
const sides = (value: Sides, phoneCap: boolean) =>
  [value.top, value.right, value.bottom, value.left].map((px) => (phoneCap && px > 0 ? `min(${px}px, 8vw)` : `${px}px`)).join(" ");

// CSS custom properties for a styled block or box. `text`: the kind of text
// the element is (FLOW-525), so its S/M/L and Advanced look apply.
export function styleVars(style: BlockStyle | undefined, text?: TextKind): CSSProperties | undefined {
  if (!style) return undefined;
  const vars = {
    ...(text ? textLook(text, style).vars : {}),
    ...(style.text ? { "--layout-text": style.text } : {}),
    ...(style.background ? { "--layout-bg": style.background } : {}),
    ...(style.border && style.border !== "none" ? { "--layout-border": style.border } : {}),
    ...(style.accent ? { "--layout-accent": style.accent } : {}),
    // FLOW-430: custom px spacing.
    ...(style.paddingPx ? { "--layout-pad": sides(style.paddingPx, true) } : {}),
    ...(style.margin ? { "--layout-margin": sides(style.margin, true) } : {}),
    ...(style.borderWidth ? { "--layout-border-width": sides(style.borderWidth, false) } : {}),
    ...(style.borderStyle ? { "--layout-border-style": style.borderStyle } : {}),
    ...(style.radiusPx !== undefined ? { "--layout-radius": `${style.radiusPx}px` } : {}),
    // FLOW-460: a button's colors; hover is the fill about 10% darker.
    ...(style.buttonFill ? { "--button-fill": style.buttonFill, "--button-fill-hover": darker(style.buttonFill) } : {}),
    ...(style.buttonText ? { "--button-text": style.buttonText } : {}),
    ...(style.buttonBorder ? { "--button-border": style.buttonBorder } : {}),
  };
  return Object.keys(vars).length ? (vars as CSSProperties) : undefined;
}
// A custom border (FLOW-430) is drawn from its widths, style and color.
const customBorder = (style: BlockStyle | undefined) => Boolean(style?.borderWidth || style?.borderStyle);
export const styleClass = (style: BlockStyle | undefined, text?: TextKind) =>
  [
    ...(text ? textLook(text, style).classes : []),
    style?.text && "layout-styled-text",
    style?.background && "layout-styled-bg",
    customBorder(style)
      ? "layout-custom-border"
      : style?.border === "none" ? "layout-border-none" : style?.border && "layout-styled-border",
    style?.radiusPx !== undefined ? "layout-custom-radius" : style?.radius && `layout-radius-${style.radius}`,
    style?.paddingPx ? "layout-custom-padding" : style?.padding && `layout-padding-${style.padding}`,
    style?.margin && "layout-custom-margin",
    style?.titleHidden && "layout-title-hidden",
    // A text's S/M/L is its own size (FLOW-525); a card's is its title's.
    !text && style?.titleSize && `layout-title-${style.titleSize}`,
    style?.accent && "layout-styled-accent",
    // FLOW-526: a saved None also turns the card's default shadow off.
    style?.shadow && `layout-shadow-${style.shadow}`,
    style?.buttonFill && "layout-button-fill",
    style?.buttonText && "layout-button-text",
    style?.buttonBorder && "layout-button-border",
  ]
    .filter(Boolean)
    .join(" ");
