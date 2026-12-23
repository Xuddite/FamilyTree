# Changelog

## Unreleased

### Layout
- New colours, with the feel of an old library: burgundy and dark brown along the top, cream pages, leather brown buttons and touches of brass. The icons along the top are now plain, to match.
- The views are now tabs along the top, in this order: Pedigree, Family, Name List, Descendants, Individual, Timeline, Relationship and Sources. Ctrl+1 to Ctrl+8 follow the new order, so some numbers have changed.
- A list of names stays beside every view except the Name List. Search it, or switch it to recent people or bookmarks. Drag its edge to make it wider or narrower. The Names button or Ctrl+B hides it.
- New: a life summary under the list of names, about whoever is highlighted: their events, parents, spouses, children, and how many notes, sources and photos they have. Click its heading to hide it.

### Settings
- New: File > Settings… (Ctrl+comma) has one window for how FamilyTree starts, where it keeps things and how it shows names and dates. Changes count straight away, and each tab can be put back to the standard settings. Until you change something, FamilyTree works as it did before.
- Starting: open the last tree or not, on the primary individual or the last person you looked at, in the view you like, with the list of names open or closed.
- Folders: choose where trees, pictures, exports and PDFs start. The second backup folder is now here instead of in the File menu; the one you chose before is kept. If a folder has gone, such as one on a USB stick, FamilyTree says so and uses the usual place.
- Choose how many backups of each tree to keep, from 10 to 500. It is 100 unless you change it.
- Names: show surnames in capitals, nicknames in the name, and a number after it (person number, ID # or FamilySearch ID).
- Dates: eight ways to show them, such as 10 Jan 1959 or January 10, 1959.
- Names and dates are only shown this way. Your tree and anything you export keep them as they were.
- Put the list of names on the left or the right, and choose the size of the text. The size is the same as Zoom in the View menu.

### Typing dates
- A date typed in numbers, such as 25/12/1959, is now understood instead of being kept as plain text. If it could be two dates, like 5/10/1959, FamilyTree asks which you mean, or you can choose in the settings to have them always read the same way. Dates in numbers that are already in a tree are not changed.
- Fixed: a date typed as 5/5/1959 lost its month and became "5/59".

### Sources
- New: say where information came from. Describe a source (a register, certificate, book or letter) once, then use it for any number of people, names, events and marriages. Each use has its own page, date, quality, text and comments. Source types, quality levels and all the details are kept when a tree goes to another program and back.
- "+ source" beside an event adds one there. "Same as last time" fills in the source and details you used last.
- Add a picture to one use of a source, such as the one line of a register that matters. Pictures like this in files from other programs are now shown too.
- "Copy to…" uses the same source for several things at once: for example one certificate for a birth, a name and both parents. The details and pictures are copied too.
- "Merge…" in the Sources tab makes two sources that are the same into one, for example after opening a file that lists a register twice. Where they differ, you choose what to keep.
- "Move to a source" turns a long note into a source, so notes can be kept short.
- The form for a source explains each box as you go, with examples that suit the type of source.
- The Sources tab lists every source, with its scans and everything it is used for.
- Sources from other programs' files, which used to be kept but not shown, now appear. They are saved in GEDCOM 7 and in every kind of export.
- Sources that are only about private or living people are left out when those people are left out of an export.

### Searching
- New: "Find everywhere" looks for words in the whole tree at once: names, places, notes, sources, photo captions, and details such as occupations and addresses. The words found are marked, and clicking a result takes you to it. Use the Search button at the top, Tools > "Find everywhere…" or Ctrl+Shift+F.
- New: Tools > "Advanced search…" finds people who fit several conditions at once, such as born before 1850 *and* with no death date. Choose from names, dates, places, events, family and more, and ask for people who fit all of the conditions or any of them.
- An uncertain date, such as "bet 1845 and 1855", only counts if all of it fits. Tick "Include uncertain dates that might fit" to see the others too.
- "Show in Name List" puts the people found in the Name List, where you can sort them, choose the columns and export them.

### Tidying the tree
- New: "Merge with…" makes two records of the same person into one. See both side by side and choose what to keep where they differ; everything else is kept from both. Unless you choose otherwise, both versions are kept, except that an exact date or place takes over from a vaguer one. One Undo puts it all back. It is in the Edit menu and in the menu for a person.
- If both records have the same husband or wife, their two families become one, with the children of both.
- FamilyTree won't merge a couple, a parent and child, or anyone with their own ancestor, and says why.
- New: Tools > "Find duplicate people…" lists people who may be in the tree twice, going by names, dates, places and family, with the reasons. Nothing is merged until you have compared them. Mark a pair as "Different people" and it isn't suggested again on this computer.
- New: Tools > "Places…" lists every place and who it is used for. Correct a spelling once and it changes everywhere. Places that look like another one are pointed out, so several spellings can become one.

### Files from other programs
- GEDCOM 7 files made by other programs keep more when saved: partners and children who are only named, notes on family links, the "locked" mark, surnames split into parts, and a note's language, translations and sources.
- If notes were shared between several places, FamilyTree says when it opens the file that each place now has its own copy.
- An event with a cause or note but no date or place is saved as having happened. If another program's file doesn't say it happened, it is shown as "Not confirmed" until you add a date or place.
- Notes with a language or source of their own now show under Notes instead of "Other imported data".

- Files opened from the older GEDCOM 5.5.1 are saved fully in the GEDCOM 7 way: old record numbers, ages in words, how two people are associated, and languages.
- Another program's own tags are no longer mistaken for FamilyTree's.
- Saved files are stricter GEDCOM 7: they start with the UTF-8 mark, give the program's real version, use the registered address for FamilySearch IDs, and never contain characters GEDCOM doesn't allow.

### Export
- The two kinds of GEDCOM 5.5.1 are now called "GEDCOM 5.5.1 (older programs)" and "GEDCOM 5.5.1, simplified". What they write is the same as before.

### Events
- Mark a single event or a whole family as private. "Leave out everything marked private" in Export then leaves those out too, with sources that are only about them. Private marks from other programs count as well.
- Give an event a "Sort as" date to place it in the order when its real date is unknown or vague. Use the ⋯ button beside the event. Sort dates from other programs are used too.
- An occupation, residence or similar with nothing filled in is no longer saved.
- On the Individual page, a burial or baptism with only a year now comes after a death or birth in that same year.
- On the Individual page, a long date no longer squeezes the place beside it into a very narrow column.

### People
- New: Living, Yes or No, when editing someone. Choose No if you know they have died but not when: this adds a death with no date. Until you choose, it shows what the dates suggest.
- Someone with no death recorded is now assumed to have died if they were born more than 125 years ago. It was 100 before, so an export that hides living people hides a few more.
- People with the same name are listed in order of birth, in the list at the side, the Name List and when choosing a person. Those with no birth date come last.

### Pedigree
- Up to 7 generations. If the window is too small for them, FamilyTree says so first.
- The arrow after the last generation moves the chart one generation along that line, instead of jumping to that person.
- Fixed: pointing at someone in the last of 6 generations could make scroll bars appear.

### Family
- Clicking someone highlights them and shows their details at the top, and nothing else moves. Double-click to go to their family.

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
