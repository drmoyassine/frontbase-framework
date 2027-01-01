# Contextual help

Use help to answer a question that the label leaves open. Explain the effect of a filter, the unit and denominator of a metric, the meaning of an unfamiliar status or what an action changes. State important exclusions. Keep instructions, warnings, permission requirements and errors visible without hover.

## Choose a pattern

- Use a clear visible label first. Avoid duplicating obvious labels in tooltips.
- Use `ControlHint` from `@/components/ui/context-help` around a single focusable control that forwards its ref. Give the control its own accessible name. Hover and keyboard focus reveal the explanation. Click and tap still perform the action. Keep essential details visible on touch screens.
- Use `HelpLabel` for a passive heading, status or metric. It has an explicit tap target, works on focus and hover, and accepts custom noninteractive content. Never nest its button inside another button, link or form label.
- Write one or two short sentences. Avoid private values, raw diagnostics and sensitive identifiers. Supply localized strings in translated surfaces and support RTL. Use a separate expandable description for long or interactive help.
- Keep the shared TooltipProvider at the app root. Portal content outside scrolling panels and constrain its width.

## Review every touched surface

1. Check unfamiliar numbers, filters, ambiguous categories, configuration fields and icon-only actions. Explain what would change and when.
2. Verify hover, Tab, Escape, touch activation, dismissal and visible focus. Check that opening help cannot save, navigate or change a setting.
3. Check a narrow viewport and panel edges. Avoid clipping, layout shifts and horizontal scrolling.
4. Add an interaction test for the first use of a pattern on a screen. Verify the original action still works.

## Adoption

Visitors & Users analytics is the first implementation. Apply the checklist as other screens change. Prioritize access rules and privacy controls, then AI Agents, Builder, Infrastructure and Marketplace. Existing screens are not yet fully covered.
