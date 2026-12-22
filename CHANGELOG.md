# Changelog

## 1.2.1 (2026-12-22)

### Fixed
- Nobody can be made their own ancestor by mistake, for example by adding someone's grandfather as their child. FamilyTree says why and keeps what you typed. Files that already contain this still open and can be put right.
- When a birth has no date but the christening does, the christening is now used for lifespans, ages and sorting. The same goes for a death with no date and a dated burial.
- "Show backups folder" now shows the backups of the tree you have open, and says so if there are none yet.
- If the screen the window was last on is no longer connected, the window opens on your main screen.

### Changed
- The Name List's Living column follows the same rule as the export's "Hide details of living people". Someone with no birth or death date is judged by their events and close family, and "Not known" is shown if there is nothing to go by.

### Behind the scenes
- Updated Electron to 45.8.2.
- All tests run automatically on GitHub when code changes.
- Removed code that was no longer used.

## 1.2.0 (2026-12-22)

### Name List
- New standard columns: ID, name, sex, one main event (birth if known, otherwise christening, marriage, death or burial) with its date and place, and age at death. More people have something to show, and it fits the window.
- If you have used the Name List before, it keeps the columns you have. For the new ones, choose Columns… and then Reset to default.
- With the standard columns (old or new), the list fits the window and the ID is no longer cut off. If you have chosen, moved or resized columns, your layout stays exactly as you set it.
- When the list is wider than the window, choosing someone no longer jumps back to the left-hand side.
- One up-and-down scroll bar instead of two.
- Marriages start with the spouse's name, then the date and place, so you can always see who. This also applies to the exported CSV list.
- People with no name are shown as "(no name)" instead of a comma.

### Pedigree
- The chart fills the window. Boxes show birth and death places when there is room for them.
- On a full-size 1920 × 1080 window, 5 and 6 generations now fit without scrolling.

### Other screens
- **Family:** on wide windows, parents are shown beside the dates. The second "add child" button is gone; use "+ Add child" beside the list of children.
- **Descendants:** the year of a marriage now comes straight after "m.", so it can't be mistaken for something else.
- **Timeline:** events are labelled under the selected person's bar, and the chart no longer runs on past today.
- **Relationship:** no longer compares the primary individual with themselves. It asks who to compare with and suggests people you looked at recently.
- **Event notes** are written in a box as wide as the form instead of a narrow one.

### Easier to read, and to use from the keyboard
- Darker grey text, larger ♂ and ♀ signs, and menu icons that no longer fade when selected.
- The "Recent" list in the side bar is laid out properly again (it had lost its layout in 1.1.0).
- Tab now reaches people in the Pedigree, Name List, Timeline and side bar, and Enter opens them. The arrow keys move around the Pedigree, the Name List and menus.
- Tab stays inside an open window, and closing it takes you back to where you were.

## 1.1.0 (2026-12-22)

### Fixed: ways your work could be lost
Earlier versions could lose work without saying so in these situations. Updating is recommended for everyone.
- **Pressing Ctrl+S while editing on the Individual page** threw away what you had just typed. It is now saved.
- **Leaving an edit form** lost what you had typed. FamilyTree now asks first when you go to another view or person, close the family editor, or close the program.
- **Dropping a file onto the window while editing** could put your edits on a different person in the newly opened tree. The file is no longer opened until you finish the edit.
- **"Restore unsaved changes?"** could be dismissed with Escape, and the recovery copy was then deleted when the program closed. It now stays until you choose.
- **Exporting** suggested your own tree's file name, so an export with people left out could replace the tree. Exports now get their own name, can't replace the tree you have open, and keep a backup of any other tree file they replace.
- **Text pasted from some web pages** contains invisible line breaks that made the saved tree impossible to open again. Such trees now open, including ones already saved.
- **Swapping the two spouses** in the family editor removed one of them from the family.
- **Backups** of trees with similar names in the same folder, such as "Smith" and "Smith family", were counted together, so one tree's backups could push out the other's.

### Privacy
If you shared a file exported by an earlier version, you may want to export it again.
- "Hide details of living people" now also leaves out the name and address of whoever made the file (the submitter).
- "Leave out people marked private" now also leaves out the dates, places, notes and photos of their marriages.
- A photo link in someone else's file can no longer make FamilyTree contact another computer.

### Opening files from other programs
- Accented letters are now read correctly from older files (ANSI, ANSEL and UTF-16). FamilyTree tells you when names are worth checking.
- One damaged line no longer stops a whole file opening. Its text is kept as a note, and you are told how many there were.

### Dates
- A date that can't be right, such as "1947-13-05" or "12 1950", is now kept as you typed it. Before, part of it could be lost.
- 29 February is now marked as wrong in years that didn't have one.

### Families and relationships
- Someone whose parent later married is no longer shown with the same parent twice. The Individual page now lists the birth parents, with the step-parent below them as "Step-father" or "Step-mother". Foster parents who share a household with a birth parent are shown the same way.
- On a parent's own Individual and Descendants pages, their child is now listed once, with a tag naming the step-parent. Before, the child was listed again under the later marriage as "step", as if they were that parent's step-child.
- Family: children in a stepfamily now have a tag naming the step-parent instead of just "step", and a person's card names their step-parent.
- A family with children but no recorded partner or marriage now says "other parent" instead of "spouse".

### Other
- Saving a person or family without changing anything no longer marks the tree as changed.
- About FamilyTree shows the right version number.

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
