// Row operations for one page of an application, for three ways to store it (CURRICULUM H5). An operation is one row
// or document read or written by key. It says nothing about their size.

export interface PageShape {
  /** Comments shown with a post. */
  comments: number;
  /** Rows or documents that carry a copy of a user's name, for each user who changes it. */
  copiesPerUser: number;
}
export type DataModel =
  /** Posts, comments and users in tables of their own, joined on reading. */
  | "separate"
  /** Comments inside the post, users apart: names are looked up. */
  | "comments-inside"
  /** Comments and names inside the post. */
  | "all-inside";

export function pageOps(model: DataModel, s: PageShape): { perView: number; perRename: number } {
  // The author of the post and those of the comments: one lookup each, all different.
  const names = 1 + s.comments;
  if (model === "separate") return { perView: 1 + s.comments + names, perRename: 1 };
  if (model === "comments-inside") return { perView: 1 + names, perRename: 1 };
  return { perView: 1, perRename: 1 + s.copiesPerUser };
}

/** Operations per page view, when `viewsPerRename` pages are viewed for each change of a name. */
export function opsPerView(model: DataModel, s: PageShape, viewsPerRename: number): number {
  const o = pageOps(model, s);
  return o.perView + o.perRename / viewsPerRename;
}

/** Page views per change of a name above which `copied` needs fewer operations than `looked`. */
export function copyBreakEven(copied: DataModel, looked: DataModel, s: PageShape): number {
  const a = pageOps(copied, s), b = pageOps(looked, s);
  return (a.perRename - b.perRename) / (b.perView - a.perView);
}
