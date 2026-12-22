# Changelog

## Unreleased

### Families and relationships
- Someone whose parent later married is no longer shown with the same parent twice. The Individual page now lists the birth parents, with the step-parent below them as "Step-father" or "Step-mother". Foster parents who share a household with a birth parent are shown the same way.
- On a parent's own Individual and Descendants pages, their child is now listed once, with a tag naming the step-parent. Before, the child was listed again under the later marriage as "step", as if they were that parent's step-child.
- Family: children in a stepfamily now have a tag naming the step-parent instead of just "step", and a person's card names their step-parent.
- A family with children but no recorded partner or marriage now says "other parent" instead of "spouse".

## 1.0.2 (2026-12-14)

### Fixed: possible data loss in the old versions (1.0.0 and 1.0.1)
The old versions could lose details in certain situations, without saying so. **This is fixed in 1.0.2**, so please update. What could happen before:
- **Editing a person or family** removed the original wording of dates (for example "during the midsummer feast"), times and map positions from their events, even if you changed something else. This mostly affects trees that came from another program, because FamilyTree itself doesn't add these details.
- **Editing a person** split any tag that had a comma in it into separate tags.
- **Opening a GEDCOM 5.5.1 file** left out map positions, the type of an event (for example a "Civil" marriage), and sources attached to notes.
- **Exporting to GEDCOM 5.5.1** left out date wording and map positions. The standard 5.5.1 export also left out tags and the private mark.
- **Saving** left out the copyright, language, note and submitter at the top of files made by other programs, and scrambled names with a "/" in them, such as "Ann/Anna".

None of this happens in 1.0.2, but updating can't bring back details that are already gone. If you think you lost something, look in the "FamilyTree backups" folder beside your tree file, which keeps up to 100 earlier versions. If your tree came from another program, the file you first opened was not changed, and opening it again in this version brings in the details that were left out.

### Privacy
- Exporting with both "Hide details of living people" and "Leave out people marked private" ticked still included living private people, shown as "Living" with their surname. They are now left out. If you shared a file exported that way, you may want to export it again.
- A family whose members are all private is now left out of GEDCOM 7 exports along with them.

### Dates and events
- Dates before the common era ("44 BCE") and in the Julian calendar ("5 Mar 1700 (Julian)") are now understood, sorted and shown on the timeline.
- The original wording of a date, when a file has one, is now shown beside it.
- Less common events from other programs now show a proper name, such as "Nationality", instead of a code such as "NATI".

### Families and relationships
- Pedigree: "+ Add father" or "+ Add mother" now adds to the set of parents being shown. Before, it could make an extra set if you had switched to someone's other parents.
- Single parents and couples who did not marry are no longer listed as "married" in the children table.
- Someone married twice to the same person is no longer said to be "also married to" someone else.
- Guardians are described like foster parents instead of step-parents, and the family editor shows the link correctly.
- Descendants marks adopted, step and foster children, and counts each person once.

### Search and layout
- Search finds names with letters such as ł, ø and ß when you type them plainly ("Lucja" finds "Łucja").
- The Name List can be filtered by "Intersex / other".
- Long names no longer wrap the status bar, and long event lists stay inside their panel.
- A photo whose file name has a stray "%" in it no longer causes an error.

### Relationship
- In "How they connect", two parents at the top are now joined by a marriage line, with one line dropping from it to both branches. Before, each parent looked like the parent of only one branch.

### Nicknames
- A person can now have several nicknames. Type them in the Nicknames box separated by commas, for example "Tom, Ted". The person's page and the Name List show all of them, and searching for any one finds the person.
- Opening a GEDCOM file now keeps every nickname. Before, only the first was kept when a person had more than one.

### Name List
- Choosing someone from the search box, Home, Back/Forward, Recent or Bookmarks now scrolls the list to them and briefly highlights their row. Before, it could look as if nothing had happened.
- If the list's filters are hiding that person, the filters are cleared and a message says so.

## 1.0.1 (2026-12-14)

### Timeline
- The parent's age at each child's birth now shows as just the number (it used to say "you 27"). Hover over it to see whose age it is.
- The age at death now sits at the end of the lifespan bar instead of the start.
- Removed the "living?" label after bars that reach the present day.

### Pedigree
- Removed the "Click to centre · double-click for family" hint from the hover card.
- Removed double-click on a box. It only worked on the person in the centre; on anyone else the first click moved them to the centre first. Use the Family tab or the right-click menu instead.

### Family
- Family notes are now shown in full under the marriage line, instead of only in a tooltip.
- Notes on family events (for example a note on a separation) are now shown there too.

### Event names
- Events are now named the same way on every screen, as nouns: Birth, Christening, Marriage, Separation, Death, Burial and so on. Before, the Family page mixed "Married" and "Born" with "Separation".
- The children's table columns are now "Birth" and "Death", and the Name List year filter offers Birth, Marriage, Death or Any event.

## 1.0.0 (2026-12-12)
- First release.
