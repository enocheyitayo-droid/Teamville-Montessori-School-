/** The school's report template: traits rated 5 (best) to 1, and suggested comments. */
export const affectiveTraits = ['Attentiveness','Honesty','Neatness','Politeness','Punctuality','Self-control'] as const;
export const psychomotorTraits = ['Handling of tools','Drawing and painting','Handwriting','Speech fluency','Sports and games'] as const;
export const reportTraits = [...affectiveTraits, ...psychomotorTraits] as const;
export type ReportTrait = typeof reportTraits[number];

const firstName = (name: string) => {
 const words = name.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
 const word = words[1] || words[0] || 'This pupil';
 return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
};
const title = (subject: string) => subject.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());

/** Suggested comment from the pupil's average and best/weakest subjects. Staff can always edit it. */
export function suggestComment(report: {pupil_name: string; average: number; subjects: {subject: string; total: number}[]}, who: 'teacher' | 'head'): string {
 const name = firstName(report.pupil_name), a = report.average;
 const ranked = [...report.subjects].sort((x, y) => y.total - x.total);
 const best = ranked[0] ? title(ranked[0].subject) : '', weak = ranked.length > 1 ? title(ranked[ranked.length - 1].subject) : '';
 if (who === 'head') {
  if (a >= 80) return `An excellent result. Well done, ${name}. Keep it up.`;
  if (a >= 70) return `A very good result. ${name} should keep working hard.`;
  if (a >= 60) return `A good result. ${name} can do even better with more effort.`;
  if (a >= 50) return `A fair result. ${name} needs to put in more effort next term.`;
  return `${name} needs to work much harder. We will support ${name} closely next term.`;
 }
 if (a >= 80) return `${name} has done excellently this term, especially in ${best}. Keep it up!`;
 if (a >= 70) return `${name} has worked very well this term, with a strong result in ${best}. More practice in ${weak} will help.`;
 if (a >= 60) return `${name} has made good progress, particularly in ${best}. ${name} should give more attention to ${weak}.`;
 if (a >= 50) return `${name} is trying. With more reading and practice, especially in ${weak}, ${name} can do better.`;
 return `${name} needs more support and practice, especially in ${weak}. Please help ${name} revise at home.`;
}
