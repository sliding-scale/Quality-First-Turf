/* What the customer chose on the form, read back from its answers: the installation types, the product for each, and which of them an area
   belongs to. The form saves an area nobody named by size alone, without its service or installation type (D-162). */

import { grassService, productsFor, services } from "../../shared/discovery";
import { soilForPricedType } from "../../shared/serviceQuestions";

type Answer = { question: string; value: string };
export type Choice = { service: string; installType: string };

export function chosenTypes(answers: Answer[]): Choice[] {
  const out: Choice[] = [];
  for (const a of answers) {
    const asked = a.question.endsWith(" install type") ? a.question.slice(0, -" install type".length) : "";
    const service = asked === "Artificial Grass Installation" ? grassService : asked;
    if ((services as readonly string[]).includes(service)) out.push({ service, installType: a.value });
  }
  return out;
}

/** The product for an installation type, or "". Grass asks for one per type; a putting green has one for the whole service. */
export function productOf(form: { answers: Answer[]; products: string[] }, service: string, installType: string): string {
  // Underground has no product; its location records the soil instead (D-172).
  if (service === "Underground") return soilForPricedType(form.answers, installType) || (form.answers.find((a) => a.question === "Underground soil")?.value ?? "");
  if (service === grassService) return form.answers.find((a) => a.question === `${installType} product`)?.value ?? "";
  const offered = new Set(productsFor(service, installType).map((p) => p.name));
  return form.products.find((p) => offered.has(p)) ?? "";
}

/** The choice an area's label points to: the type itself, its "<type> job", or the name the customer gave it. Null unless exactly one does. */
export function choiceForLabel(answers: Answer[], label: string): Choice | null {
  const hits = chosenTypes(answers).filter((c) =>
    label === c.installType || label === `${c.installType} job` ||
    answers.some((a) => a.question === `${c.service} area` && a.value === `${c.installType}: ${label}`));
  return hits.length === 1 ? hits[0] : null;
}

/** The answers and products with the products picked on the visit's work areas in place of the form's, for the quote planner. The planner
 *  prices one product per installation type, so the first area of a type decides it. */
export function withAreaProducts(
  answers: Answer[], products: string[], areas: { service?: string; installType?: string; product?: string }[],
): { answers: Answer[]; products: string[] } {
  let nextAnswers = answers;
  let nextProducts = products;
  const done = new Set<string>();
  for (const { service, installType, product } of areas) {
    if (!service || !installType || !product || done.has(`${service}/${installType}`)) continue;
    done.add(`${service}/${installType}`);
    if (service === grassService) {
      const question = `${installType} product`;
      nextAnswers = [...nextAnswers.filter((a) => a.question !== question), { question, value: product }];
    } else {
      const offered = new Set(productsFor(service, installType).map((p) => p.name));
      if (offered.has(product)) nextProducts = [...nextProducts.filter((p) => !offered.has(p)), product];
    }
  }
  return { answers: nextAnswers, products: nextProducts };
}
