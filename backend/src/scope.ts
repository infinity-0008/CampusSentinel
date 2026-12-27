type Section = { _id: string; coordinatorId: string; batchId: string };
type Offering = { _id: string; sectionId: string; subjectId: string };

export function availableCourses(
  actor: { role: string; sourceId: string },
  sections: Section[],
  offerings: Offering[],
  assignments: string[],
  managedBatches: string[],
  enrollment?: string,
) {
  const visible = sections.filter((section) => {
    if (actor.role === "ADMIN") return true;
    if (actor.role === "STUDENT") return enrollment === section._id;
    return actor.role === "TEACHER";
  });
  return visible.flatMap((section) => {
    const all =
      actor.role !== "TEACHER" ||
      section.coordinatorId === actor.sourceId ||
      managedBatches.includes(section.batchId);
    const subjects = offerings
      .filter((item) => item.sectionId === section._id && (all || assignments.includes(item._id)))
      .map((item) => item.subjectId)
      .sort();
    return subjects.length ? [{ sectionId: section._id, subjects }] : [];
  });
}
