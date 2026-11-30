/* Add-ons on the consultation worksheet (user, 2026-11-29). The customer form keeps them as answers ("<owner> add-on" for the name,
   "<owner> add-on quantity" for "<name>: <number>"); the worksheet keeps them as a list and hands the quote planner the same answers. */

export type AddOn = { question: string; name: string; quantity: number };
type Answer = { question: string; value: string };

const MAX_ADDONS = 40;

export function addOnsFromAnswers(answers: Answer[]): AddOn[] {
  return answers.filter((a) => a.question.endsWith(" add-on")).map((a) => {
    const stated = answers.find((q) => q.question === `${a.question} quantity` && q.value.startsWith(`${a.value}: `));
    const n = stated ? Number(stated.value.slice(a.value.length + 2)) : 1;
    return { question: a.question, name: a.value, quantity: Number.isFinite(n) && n > 0 ? n : 1 };
  });
}

/** The form's answers with its add-ons replaced by the worksheet's. */
export function answersWithAddOns(answers: Answer[], addOns: AddOn[]): Answer[] {
  const rest = answers.filter((a) => !a.question.endsWith(" add-on") && !a.question.endsWith(" add-on quantity"));
  return [...rest, ...addOns.flatMap((x) => [{ question: x.question, value: x.name }, { question: `${x.question} quantity`, value: `${x.name}: ${x.quantity}` }])];
}

export function checkAddOns(addOns: AddOn[]): string | null {
  if (addOns.length > MAX_ADDONS) return `A visit can have up to ${MAX_ADDONS} add-ons.`;
  for (const x of addOns) {
    if (!x.name.trim() || x.name.length > 120 || !x.question.endsWith(" add-on") || x.question.length > 160) return "Choose an add-on from the list.";
    if (!Number.isFinite(x.quantity) || x.quantity <= 0 || x.quantity > 1_000_000) return `Enter a quantity above zero for ${x.name}.`;
  }
  if (new Set(addOns.map((x) => `${x.question}|${x.name}`)).size !== addOns.length) return "Each add-on can be listed once.";
  return null;
}
