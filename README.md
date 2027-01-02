# FamilyTree

**A free, lightweight family tree editor for Windows.**

FamilyTree does one job and keeps it simple: no account, no subscription, no cloud and no database to set up. Install it, open a tree and start editing. Your tree is saved as a standard **GEDCOM** (`.ged`) file on your own computer, so it works with other genealogy programs and never gets locked into one app or uploaded anywhere.

## Why lightweight?

- **Just one file:** your whole tree is a single `.ged` file you can copy, back up or email
- **Nothing to sign up for:** no login, no internet connection needed, no ads
- **Simple to learn:** the views and edit windows you need, without a maze of menus
- **Quick to start:** opens straight to your tree

## Download and install

1. Go to the [**Releases**](../../releases/latest) page.
2. Under **Assets**, download **`FamilyTree Setup x.y.z.exe`**.
3. Double-click the downloaded file to install.

**"Windows protected your PC"?** FamilyTree isn't code-signed (a paid certificate from Microsoft), so Windows SmartScreen may warn you the first time. Click **More info**, then **Run anyway**.

The installer lets you choose the install folder, adds a desktop shortcut, and lets you open `.ged` files in FamilyTree by double-clicking them.

## Features

- **Views:** Pedigree (up to 7 generations), Family, Tree (everyone on one chart to move around and zoom), Name List, Descendants, Individual, Timeline, Relationship and Map
- **A list of names** beside every view, with search, recent people, bookmarks, a short life summary, and births, marriages and deaths on this day
- **Several trees at once:** open up to four in tabs, and drag people from one to another
- **Searching:** find words anywhere in the tree, or people who fit several conditions at once
- **Sources:** record where each fact came from, once, and use it for as many people and events as you need, with templates for common kinds of source
- **Notes** with bold, italics, lists and spell check
- **Photos, documents, sound and video** attached to people and sources
- **Tidying up:** find people who are in the tree twice and merge them side by side, and correct a place name everywhere at once
- **Finding problems:** list dates in an impossible order, unlikely ages and missing details
- **Reports:** family group sheet, pedigree chart, descendant list, narrative report, timeline and birthday calendar, to print or save as PDF, Word, Excel, HTML, EPUB or Markdown
- **Wall charts:** box, hourglass, bow tie and fan charts, on one page, several sheets or one large PDF
- **"How are they related?"** Works out blood, half, step and in-law relationships between any two people
- **Open any GEDCOM file**, including files exported from other genealogy programs
- **Saves as GEDCOM 7**, and can export to other GEDCOM versions for older software
- **Private export:** share a copy that hides people who are still living, and choose who and what to include
- **Automatic backups:** every save keeps a dated copy in a `FamilyTree backups` folder next to your tree
- **Back up with photos:** save your tree with its photos and files in one file, and restore it on any computer
- **Settings** for colours, names, dates, text and button size, folders, backups and how the program starts
- **Review your changes** before you save, with what each detail was before and what it is now
- Undo and redo, recent files, print and save pages as PDF

## Your data

FamilyTree has no account, no cloud and no tracking. Everything stays in the `.ged` file you choose and its backups folder.

## Building from source

You'll need [Node.js](https://nodejs.org/) (version 22.12 or newer).

```sh
git clone https://github.com/Xuddite/FamilyTree.git
cd FamilyTree
npm install
npm start          # run the app
npm test           # run the tests
npm run dist       # build the Windows installer into dist/
```

FamilyTree is built with [Electron](https://www.electronjs.org/).

## License

[MIT](LICENSE): free to use, change and share.

The place names in `src/data` are from [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), selected and repacked. The map outlines are from [Natural Earth](https://www.naturalearthdata.com/) (public domain). The detailed coast, lakes, borders and roads (`src/data/detail.bin`) are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), made from their data with `tools/make-map-detail.js`, and that file is available under the same [Open Database License](https://opendatacommons.org/licenses/odbl/).
