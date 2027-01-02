# Changelog

## 2.4.1 (2027-01-02)

- Fixed: if the folder of a tree opened through a linked folder or a network drive was renamed or disconnected, the message did not say that the folder was not found.

## 2.4.0 (2027-01-02)

### Wording
- Buttons, menus, messages, tooltips and reports are shorter and use standard terms. Each feature has the same name everywhere.
- Menus: "Export GEDCOM…" is now "Export…", "Save page as PDF…" is now "Save as PDF…", and "Find duplicate people…" is now "Find duplicates…". Edit menu commands match the right-click menu.
- Source templates use standard field names, such as Repository, Call number, Informant and Date accessed.

### Sources, notes and names
- Fixed: a call number was lost if the source had no repository, and an address was lost if the repository had no name.
- Fixed: adding a second page from the same website changed the web address of the first source.
- Fixed: renaming a repository deleted its other details.
- Fixed: editing one field of a source joined the lines in its other fields.
- Fixed: changes to the type of a name were not always saved. Only the first name can have the type Name.
- Fixed: a note lost its language and source if it ended in a space or was edited. Notes with the same text no longer share them.
- Web addresses of links in formatted notes are now shown after the link text, and are kept when the note is edited.
- Fixed: numbers with commas, such as film numbers, changed when editing a source made from a template.
- Fixed: viewing a photo could change its caption.
- Years entered with two digits, such as 12 Jun 85, must now be confirmed instead of being saved as the year 85.
- New sources and their citations are entered separately. Volume, page and line can have separate fields.
- Source templates are filled in with details already in the tree, such as the name and date.

### Private and living people
- Fixed: with living people hidden, exports could include photos of living people with captions, and people with no birth date who may be living.
- Fixed: with living people hidden, exports could include a photo of a living person that was also attached to a source, details of an adoption by a living person, and sources used only by the submitter or by sources of a living person.
- Fixed: with private details excluded, exports could include how a person became the child of someone marked private.
- Fixed: with private details excluded, exports could include adoptions, "did not marry", event addresses, names of witnesses, and notes, copyright lines and records from other programs.
- People with no recorded death are now assumed to have died if they were born more than 105 years ago (previously 125). Exports that hide living people will therefore show more people.
- Living can now be set to Yes at any age if no death or burial is recorded. These people are hidden in exports that hide living people.
- Exports that hide living people no longer include full file paths of photos or the primary individual.
- Exports and reports exclude people and details marked private by default.
- The Export window now starts with People and Living people, and shows the number of people marked private.
- With living people hidden, the Export window warns that notes and captions of other people may still mention them.
- Files outside the folder of the tree are listed for confirmation before they are included in an export.

### Opening and exporting files
- Fixed: incomplete files opened without a warning.
- Fixed: spaces after links in a file removed family links.
- More details are imported from GEDCOM 5.5.1 files, including names, family links, events, shared notes and photos. Details that cannot be imported are listed.
- Fixed: photo records not attached to anyone were deleted.
- Fixed: accented characters were incorrect in older GEDCOM files from Macintosh and MS-DOS programs.
- Fixed: GEDCOM files starting with a blank line could not be opened.
- An error message is shown when opening a file that was moved or deleted, or is on a disconnected drive.
- Fixed: deaths marked in a file as not having happened were shown as deaths.
- Damaged or malicious files can no longer prevent the program from starting. If the program stops working, it can be restarted from the error message.

### Saving, backups and photos
- If a tree file was changed by another program, confirmation is required before replacing it.
- "Save as" to another folder now copies all photos and files, including for older GEDCOM files.
- Fixed: a photo could be added to the wrong tree when switching tabs during copying.
- Fixed: a person copied to another tree could get another person's photo.
- A "Copying files…" window with a Cancel button is shown when copying takes longer.
- Closing the program during a copy, backup or export now requires confirmation.
- Automatic backups are only created when the tree has changed, and older backups are only deleted after a successful save. Manual backups are never deleted automatically.
- Failed autosaves are retried, and a message is shown if they continue to fail.
- When restoring a backup without photos, missing files are listed. Files that are not family trees are rejected before anything is copied.
- Restore from backup opens the backups folder by default and is available on the welcome screen.
- New trees use the file name as their title until renamed.
- If the folder of an open tree is renamed or moved, nothing is saved to the old location. A new location can be chosen.
- Opening a file that is already open, including through a shortcut to its folder, switches to its tab.
- `Ctrl+S` with a window open now shows a message that the tree was not saved.

### Views
- Small buttons are larger and easier to read.
- The names sidebar closes automatically when there is not enough space, and names in Family are no longer cut off. All tabs, and Save, Undo and Redo, stay within the window.
- The names sidebar shows at least ten people on a laptop screen. On this day and Life summary close when there is not enough space, and can be reopened.
- Messages are shown for longer, have a Close button and no longer overlap.
- New: Help > Keyboard shortcuts (`F1`).
- After a person is saved, the keyboard focus returns to the button that opened the form.
- Name List has a "#" filter for people with no surname, or with a surname that does not start with A–Z. The "Birth/Mar/Death label" column is now "Birth/Mar/Death event".
- The Reports menu is disabled when a tree is empty.
- Name List shows birth and death dates and places by default. Fixed: ID numbers were sorted as text, and couples without a marriage date were mixed with unmarried people.
- Fixed: text starting with =, +, - or @ could be read as a formula when an exported name list was opened in a spreadsheet.
- Right-click menus for people are shorter. Views are under "Show in".
- In Family, the link "and 3 more marriages below" goes to the other marriages.
- Pedigree shows long titles in full, and the seventh generation has larger text.
- Fixed: Descendants, its report and its charts could omit people when relatives of different generations married.
- Fixed: some in-laws were shown with a distant relationship instead of the closest one.
- Screen readers now read field names in the edit windows, and messages.
- Timeline no longer shows warnings for dates that may be correct, or for adopted children. Fixed: Timeline showed a year 0.
- Find problems now reports dates in the future.
- Fixed: the map in Places did not move to the entered or selected position.
- The Individual view uses one column in narrow windows. Previously, events were hidden behind the panels on the right, and place names were broken mid-word.

### Adding people
- The form for a new person starts with Birth and Death. ID #, FamilySearch ID and Tags are under "More details".
- A name entered in a search is used for the new person. Press Enter to add a person when there are no matches.
- The button to remove an event now has a bin icon, to distinguish it from the X that clears a field.
- Fixed: the highlighted person could scroll out of view when using the arrow keys.
- Find duplicates no longer searches again after each "Not a duplicate".
- People who are already a parent are no longer suggested as the other parent.
- Fixed: merging two people who were each other's friend or witness made the person their own friend.
- Fixed: deleting one spouse of a couple without children deleted their marriage details.

### Reports
- Fixed: the Narrative report used "is" for a person who has died if the death is private and excluded.

### Search
- Name searches list matches on the main name first, and show the matching name for other results.
- Advanced search for notes and sources includes those of marriages.

### Settings
- The tabs are now "Startup and saving", "Folders", "Names and dates" and "Display". UI scale is first on the Display tab. The window is larger and shows more settings.

### Map and places
- The map is more detailed when zoomed in, with coastlines, lakes, large rivers, county and region borders, and main roads for the whole world. It still works offline. The program is about 31 MB larger.
- New: "Save and next" in Places saves a position and goes to the next unsaved place.
- Places can be filtered by unsaved, uncertain or not found positions, and sorted by country and county, position or number of uses. The number of places with a saved position is shown.
- The map in Places is larger and labels the selected place. If only the town of a church or street was found, the pin shows the town name. After the pin is moved, the town keeps its own label.
- In the Map view, exact matches can be saved with "Save position" without opening Places.
- In small windows or at a large UI scale, the filters and key of Map and Tree are behind buttons.
- The Map view opens faster the first time. Places are looked up in the background after startup.

## 2.3.0 (2027-01-01)

### Adding people
- New: if someone you add looks like a person already in your tree, they are shown before anything is added. Go to that person, use them as the relative instead of adding a new one, keep editing, or add the new person anyway. The check compares names, dates, places and family. You can turn it off in File > Settings.

### Photos in Pedigree and Family
- New: Pedigree can show each person's main photo beside their name. Turn it on in File > Settings > Display. Photos are shown where the boxes are large enough, so choose fewer generations to see more of them.
- New: you can turn off the photo in the Family view in the same place.
- In Pedigree, places that are too long for their box now end with a whole name, such as "Elmsworth, Northshire", instead of being cut off in the middle of a word. Point at a person to see the full place.
- Fixed: the bottom of the dates was cut off in Pedigree's smaller boxes.

### Text boxes
- Every text box now has an X in its corner that deletes all the text in it. Before, only the search boxes had one. It appears when you point at a box with text in it or type in it, and `Ctrl+Z` brings the text back.

### Several trees at once
- New: open up to four trees at the same time, each in its own tab. File > Open now adds a tab instead of replacing the tree you have open. With one tree open, no tabs are shown.
- Trees with the same title show their file names instead, so you can tell them apart.
- Each tab keeps its own view, selected person, history, undo steps and unsaved changes. Switch with a click or `Ctrl+Tab`, and close a tree with `Ctrl+W`.
- New: copy people to another tree. Drag a name onto the other tree's tab, or right-click it and choose "Copy to another tree…". Copy one person, their close family, ancestors, descendants, relatives or everyone, with their notes, sources, photos and files.
- People who are already in the other tree aren't copied twice. New relatives are linked to them, and their own details aren't changed.
- If someone you copy looks like a person already in the other tree, they are listed as a possible duplicate. Tick them to link to that person instead of copying them again.
- With more than one tree open, names in the Tree view and on the Timeline can be dragged too. Drag the background to move the Tree view.
- All the trees you had open are opened again on startup. You can turn this off in File > Settings.
- Unsaved changes in every open tree are restored after a crash or power cut.

### Backups
- New: File > "Back up…" saves a copy of your tree wherever you choose. Tick "Include photos and files" to save the tree and everything attached to it in one file (.gdz), including photos kept in other folders. It uses GEDZIP, the GEDCOM 7 standard for this, and can be opened as an ordinary zip file.
- If any photos or files can't be found, they are listed before the backup is made.
- New: File > "Restore from backup…" puts the tree and its files in a new folder and opens it. It also restores the automatic backups. Nothing you already have is replaced.
- .gdz files from other programs can be opened with File > Open.

### Export
- Choose who to export: everyone, someone's ancestors, descendants or blood relatives, the people shown in the Name List, or bookmarked people.
- Living people can now be exported with their names only, as well as hidden or in full.
- Choose whether to include notes, sources, photos and files, contact details and the submitter.
- GEDCOM 7 exports can include copies of the photos and files, in one .gdz file.
- The GEDCOM version and what to include are remembered. Living people are always hidden unless you choose otherwise.

## 2.2.0 (2026-12-27)

### Saving
- New: see your unsaved changes before you save. Choose File > Review changes, or click "Unsaved changes" at the bottom of the window. It lists everyone and everything you have added, changed or deleted, with each detail before and after.
- When FamilyTree asks whether to save your changes, you can now choose "Review changes" first.

## 2.1.1 (2026-12-27)

### Opening files
- Fixed: "Last changed" times from other programs' files were read as UTC, so they were shown hours early or late, sometimes on the wrong day. Trees you have already saved in FamilyTree keep the wrong times. To correct them, open the original file again.
- Fixed: people, families, photos, sources and repositories with no "last changed" date were given the date the file was opened.
- Fixed: Old Style dates written like 7/07 MAR 1737/1738 were kept as text. They are now recognised, including in trees you have already saved.

### Export
- GEDCOM 5.5.1 files now have "last changed" times in local time, because that format can't say a time is UTC.

## 2.1.0 (2026-12-27)

### Tree view
- Lines are easier to follow: fewer of them cross, there is more space between them, and a line that crosses another family's line has a small gap.
- All lines are now straight with square corners, including links to other parts of the tree, which used to be long curves. These now run between the names.
- Only direct ancestors have bold lines. The lines to their brothers and sisters are now thinner.
- Someone with both birth and adoptive parents has a separate line to each couple. If the couples share a parent, that parent is shown between both partners.
- Point at a person to highlight their parents, partners and children. Everyone else fades.
- Long names are shortened less. ID numbers, if you show them, are now next to the dates.
- The zoom buttons are now below the chart, so they no longer cover names.

### Map
- In one person's life, a circle for several events now shows exactly which ones, such as "1, 2, 4" instead of "1–4".
- Journeys there and back are now two separate curved lines instead of one on top of the other.
- Long journeys, such as Australia to Canada, are now drawn straight across the map instead of leaving at one edge and coming back at the other.
- Choosing a place from the list zooms in to it. Going back to the list shows the map as it was.
- Filter the map by event type and years, such as births from 1850 to 1900.
- "Who was here" lists each person once, with all their events at that place.
- Circles no longer overlap. Places too close together share one circle until you zoom in.
- Country names now stay in view when only part of the country is on the map, or when a circle is in the way.

### Timeline
- Fixed: right-clicking a person in the Timeline now opens their menu.

## 2.0.0 (2026-12-24)

### Layout
- New colour scheme inspired by old libraries: burgundy, dark brown, cream and brass, with simpler toolbar icons to match.
- Views are now tabs along the top: Pedigree, Family, Tree, Name List, Descendants, Individual, Timeline, Relationship and Sources. Ctrl+1 to Ctrl+9 follow the new order, so some shortcuts have changed.
- New names sidebar in every view except the Name List. Search it, or switch to recent people or bookmarks. Drag its edge to resize it, and use the Names button or Ctrl+B to show or hide it.
- New life summary under the names sidebar, showing the selected person's events, parents, spouses, children, and number of notes, sources and photos. Click its heading to collapse it.
- New "On this day" section at the bottom of the names sidebar, listing births, marriages and deaths in your tree on today's date. Click a name to go to that person, or click the heading to collapse it.
- The back and forward buttons on a mouse now go to the previous and next person, like the Back and Forward buttons in the toolbar.
- Buttons, messages and settings throughout the app have been reworded to be shorter and clearer.

### Tree view
- New: the Tree tab shows the whole tree on one chart, with ancestors and descendants together. The father's family is on the left, the mother's on the right, and siblings, spouses and descendants are in the middle.
- Drag to move around, and use the mouse wheel to zoom. When zoomed out, the main surnames are shown instead of every name.
- Click a person to select them. The chart shows how they are related and highlights the line that connects them. Double-click a person to centre the tree on them.
- Show everyone, only blood relatives and spouses, or only ancestors and descendants.
- Also works from the keyboard: arrow keys to move between people, Enter to select, and +, - and 0 to zoom.

### Map
- New: the Map view shows where everyone in your tree was. Each circle shows how many people were there. Click one, or a place in the list, to see who was there and when.
- Show one person's life instead: numbered in order, with lines from place to place. Use the button above the map, or "Map" in a person's right-click menu.
- Uncertain positions are drawn with a dashed outline, and you can hide them. Places that aren't on the map are listed, with a link to Tools > "Places…" to set them.
- Everything works without an internet connection. Set positions, or save the suggested ones, in Tools > "Places…".

### Typing places
- New: places are suggested while you type, from your tree and from a list of places around the world. Use the mouse or the arrow keys to choose one, or keep what you typed.
- Suggestions are written the way your tree writes places. British places get their county from before 1974 where it is known, with a note of where they are now.
- New setting: "Check counties" (File > Settings… > Program) shows a message when a place doesn't match the county, province or country typed after it. Tools > "Places…" can list those already in your tree. It is off by default, and never changes your tree.

### Reports and charts
- New: the Reports menu has seven reports, each with a preview and its own options. You can also right-click a person and choose "Reports…". Nothing in your tree is changed.
- Family group sheet: a couple and their children on the classic form, with gaps to fill in by hand.
- Pedigree chart: 4 or 5 generations per page. Further pages are numbered and follow on from the first.
- Descendant list: every descendant, numbered and indented by generation, with spouses.
- Narrative report: a family history in full sentences, for a person's descendants, their ancestors or just that person, with numbered sources.
- Timeline: a person's life with their family's events, ages and a chart of who lived when.
- Calendar: birthdays and wedding anniversaries for any year, one month per page.
- Box, fan and wall charts: ancestors, descendants, hourglass, bow tie and fan. Fit a chart on one page, print it on multiple sheets to join together, or save it as one large page for a print shop.
- Print, or save as PDF, Word, Excel, web page (HTML), e-book (EPUB) or Markdown. Box, fan and wall charts can be saved as PDF or HTML. In Word, Excel and Markdown, a pedigree chart is saved as a table.
- Choose the paper size (A4 to A0, Letter, Legal or Tabloid) and orientation, whether to include notes and sources, and whether to hide living people or exclude everything marked private.
- Reports use your name and date settings. Options are remembered on this computer.
- New setting: Measurement units, in centimetres or inches, for the size of wall charts.

### Settings
- New: File > Settings… (Ctrl+comma) puts all your preferences in one window. Changes apply immediately, and "Restore defaults" resets a tab.
- Startup: choose whether to open the last tree, which person and view to open to, and whether the names sidebar is open.
- Folders: set default locations for trees, pictures, exports, reports and PDFs. The second backup folder has moved here from the File menu, and your existing choice is kept.
- Backups: choose how many to keep per tree, from 10 to 500. The default is 100.
- Names: show surnames in capitals, include nicknames, and show an ID after each name.
- Dates: choose from eight date formats, such as 10 Jan 1959 or January 10, 1959.
- Name and date settings affect how they are displayed and in reports, not what is saved in your tree or exported to GEDCOM.
- Display: move the names sidebar to the left or right, and set the UI scale.
- Themes: choose from nine colours. Burgundy is the default. Contrast can be set to Standard, High or Maximum.
- Chart background: choose a background colour for Pedigree, Family and Tree. It isn't printed.
- Tree colour: show a coloured strip at the top of the window to help you tell your trees apart. It is saved on this computer for each tree file.

### Typing dates
- Numeric dates such as 25/12/1959 are now recognised instead of being saved as text. If a date is ambiguous, like 5/10/1959, FamilyTree asks which you mean, or you can set a default in Settings. Existing dates in your tree aren't changed.
- Fixed: 5/5/1959 was changed to "5/59".
- Fixed: a month and year typed in numbers, such as 5/1990, lost its century and was saved as the year 90. If you typed dates this way in an older version, search for them and check the year.
- Fixed: dates such as 1850/60 or 1914/18 were counted as the second year. They are now kept as text without a year, so they no longer affect sorting and ages. Old Style dates such as 1700/01 still work.
- Fixed: "between 5 and 10 May 1850" was read as starting in the year 5, and a range with one Old Style year was damaged when saved.

### Sources
- New: record where information came from. Add a source (a register, certificate, book or letter) once, then use it for any number of people, names, events and marriages. Each use has its own page, date, quality, text and comments. Source details are kept when importing and exporting.
- Click "+ source" next to an event to add one. "Use last source" fills in the last source and details you entered.
- Attach pictures to a single use of a source, such as one line of a register. These pictures are now also imported from other programs' files.
- "Copy to…" adds the same source, details and pictures to several people or events at once.
- "Merge…" in the Sources tab combines duplicate sources. Where they differ, choose which details to keep.
- "Move to source" turns a long note into a source.
- The source form shows help and examples for each field, based on the source type.
- The Sources tab lists every source, with its pictures and everything it is used for.
- Source templates: click "Use a template…" in the source form, choose the kind of source (census, certificate, headstone, book and more than 20 others) and fill in a few fields. FamilyTree writes the title, publisher and other details for you, with a preview. You can edit them afterwards.
- When you use a source, there are separate boxes for the parts of an entry, such as district, page and line for a census. They fill in the "Volume / page / film number" box.
- Sources from other programs' files are now displayed. Before, they were kept but hidden. They are saved in GEDCOM 7 and included in every export format.
- Exports that exclude private or living people also exclude sources used only for them.

### Notes
- New: bold, italics, bulleted lists and numbered lists in notes and comments. Use the buttons above the note, or Ctrl+B and Ctrl+I. They are kept in reports too. Other programs show the same note as plain text.
- New: spell check in notes. Misspelled words are underlined, and right-clicking one shows suggestions. It uses the languages installed in Windows, so nothing is downloaded. Choose the language or turn it off in Settings > Program.
- Notes with formatting from other programs are now shown with it, instead of with HTML codes.

### Photos and files
- New: attach documents, sound and video as well as photos. Sound and video play in FamilyTree, and documents open in their usual program.
- Advanced search and the Name List can show who has documents, sound or video.

### Searching
- New: "Search tree" searches names, places, notes, sources, photo captions and other details such as occupations and addresses. Matches are highlighted, and clicking a result opens it. Use the Search button, Tools > "Search tree…" or Ctrl+Shift+F.
- New: Tools > "Advanced search…" finds people using several conditions, such as born before 1850 *and* with no death date. Search by name, date, place, event, family and more, and match all or any of the conditions.
- Uncertain dates, such as "bet 1845 and 1855", only match if the whole range fits. Select "Include possible matches for uncertain dates" to see the rest.
- "Show in Name List" opens the results in the Name List, where you can sort them, choose columns and export.

### Cleaning up your tree
- New: "Merge with…" combines two records of the same person. Compare them side by side and choose which details to keep where they differ. Other details from both are kept, except that an exact date or place replaces a less exact one. You can undo the merge in one step. Find it in the Edit menu or by right-clicking a person.
- If both records have the same spouse, their families are combined, along with the children.
- FamilyTree won't merge a couple, a parent and child, or a person and their ancestor, and explains why.
- New: Tools > "Find duplicate people…" lists possible duplicates based on names, dates, places and family, with the reasons for each. Nothing is merged until you confirm it. Pairs marked "Not a duplicate" aren't suggested again on this computer.
- New: Tools > "Find problems…" lists dates in an impossible order, unlikely ages, and missing names or sex. Click a name to go to that person, or edit the details from the list. It never changes your tree itself. Problems marked "Ignore" are hidden on this computer.
- Problem options: choose which checks to make and set their limits, such as the highest age at death. Approximate dates are only reported if no possible date fits.
- "Show problem alerts" in Settings shows ⚠ next to people with a possible problem. It is off by default.
- New: Tools > "Places…" lists every place and where it is used. Rename a place once to update it everywhere. Similar places are flagged so you can combine different spellings.
- New: "Places…" also shows each place on a map and saves its position. FamilyTree suggests a position from a list of 7 million places around the world, including many old counties and countries, and says whether it is an exact match, one of several, or only the town or area. Choose the right one, click the map, or enter coordinates.
- "Save all exact matches" saves every certain position in one step. You can undo it.
- Positions are saved as standard GEDCOM, so other programs can use them. Nothing is saved until you choose to.
- The map and the place list come with FamilyTree, so no internet connection is needed. The installer is larger because of them (about 170 MB).

### Files from other programs
- More data from other programs' GEDCOM 7 files is kept when saving: partners and children recorded by name only, notes on family links, the "locked" mark, surname parts, and the language, translations and sources of notes.
- FamilyTree now tells you when shared notes are copied to each place they were used.
- An event with only a cause or note is now saved as having happened. If an imported file doesn't confirm that an event happened, it is shown as "Not confirmed" until you add a date or place.
- Notes with their own language or source now appear under Notes instead of "Other imported data".
- Files opened from GEDCOM 5.5.1 are fully converted to GEDCOM 7, including old record numbers, ages in words, associations between people, and languages.
- Fixed: custom tags from other programs could be mistaken for FamilyTree's own.
- Saved files follow the GEDCOM 7 standard more closely: they start with the UTF-8 mark, include the program version, use the registered address for FamilySearch IDs, and never contain characters GEDCOM doesn't allow.
- Fixed: GEDCOM 5.5.1 files with a title in the name showed it twice ("Dr. Dr."), and "@" in notes and e-mail addresses was doubled.
- Fixed: some details in GEDCOM 5.5.1 files were not imported, such as notes on family links and more than one file in a photo record.
- Fixed: when two records in a file had the same number, the first one was lost. Both are now kept, and a message tells you.

### Export
- Fixed: exports that exclude private or living people could still include notes and associations about them that were recorded on someone else, and details marked confidential by other programs.
- A message is now shown if a file can't be exported, for example because it is open in another program.
- One of the two GEDCOM 5.5.1 options is now called "GEDCOM 5.5.1, simplified".

### Events
- Mark a single event or a whole family as private. "Exclude everything marked private" in Export now excludes these too, along with sources used only for them. Privacy marks from other programs are also recognised.
- Set a "Sort as" date to position an event whose date is unknown or vague. Click the ⋯ button next to the event. Sort dates from other programs are also used.
- Empty occupations, residences and similar events are no longer saved.
- On the Individual page, a burial or baptism with only a year is now listed after a death or birth in the same year.
- Fixed: long dates on the Individual page left too little room for the place.

### People
- New: a Living option (Yes or No) when editing a person. Choose No if you know they have died but not when. This adds a death with no date. Until you choose, FamilyTree works it out from the dates.
- People with no recorded death are now assumed to have died if they were born more than 125 years ago, up from 100. Exports that hide living people will therefore hide a few more.
- People with the same name are now sorted by birth date in the names sidebar, the Name List and person pickers. Those with no birth date are listed last.

### Pedigree
- Show up to 7 generations. FamilyTree warns you if the window is too small.
- The arrow after the last generation now moves the chart back one generation instead of jumping to that person.
- Fixed: hovering over someone in the last of 6 generations could make scroll bars appear.

### Family
- Clicking a person now selects them and shows their details at the top without changing the view. Double-click to go to their family.

### Name List
- Fixed: sorting largest first could give the wrong order for ages, numbers and dates.
- The arrow keys now work after clicking a row, and the age of a baby who died before their first birthday is shown.
- Fixed: names written without a space, such as Chinese, Japanese and Korean names, couldn't be found by the name shown.

### Saving and backups
- The second backup folder now has a folder for each tree, so trees with the same file name keep their own backups. Backups already there are left alone.
- Fixed: saving twice within a second replaced the backup of the previous version.
- Fixed: "All changes saved" could be shown when there were unsaved changes, after undoing a very long list of changes or making a change during a save.
- "Save as" to another folder now tells you if any photos or files couldn't be copied, and always saves with the .ged ending.
- Fixed: settings could be reset if the settings file was in use when FamilyTree started.

### Other fixes
- Back and Forward no longer go to people who have been deleted.
- Opening another tree no longer shows photos, filters or the person chosen in Relationship from the previous one.
- Deleting someone no longer deletes the photos and sources of their family, and their ID isn't used again for someone new.
- Twins are now listed in the order you add them.
- Other names with only a prefix or suffix are no longer deleted when you edit a person.
- Text can be dragged into text boxes.

### Privacy
- FamilyTree has always blocked internet connections. It now also blocks WebRTC (used for video calls in browsers), which the block didn't cover. FamilyTree never used it.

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
