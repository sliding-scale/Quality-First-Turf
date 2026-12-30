/* Site plan items grouped by category (D-231, editable since D-262): the Plan view's Items panel shows them under these headings, in the
   business's order, and Settings > Site plan items sorts its table the same way. Inside a group the list's own order stays. The rules
   live in convex/crm/lib/sitePlanCategories.ts, shared with the backend. Relative imports, for the tests. */

export {
  DEFAULT_CATEGORIES,
  OTHER_ID,
  OTHER_NAME,
  byCategoryOrder,
  categoriesOrDefault,
  categoryIdOf,
  groupByCategory,
  type CategoryLike,
} from "../../convex/crm/lib/sitePlanCategories";
