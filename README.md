# FamilyTree

**A free, lightweight family tree editor for Windows.**

FamilyTree requires no account, subscription or internet connection. Trees are saved as standard **GEDCOM** (`.ged`) files on your computer and can be opened in other genealogy programs.

- **Single file:** the whole tree is one `.ged` file that can be copied, backed up or emailed
- **Offline:** no account, no ads, no tracking
- **Lightweight:** installs and starts quickly

## Download and install

1. Go to the [**Releases**](../../releases/latest) page.
2. Under **Assets**, download **`FamilyTree Setup x.y.z.exe`**.
3. Double-click the downloaded file to install.

**"Windows protected your PC" message:** FamilyTree is not code-signed, so Windows SmartScreen may show a warning the first time. Click **More info**, then **Run anyway**.

The installer creates a desktop shortcut and associates `.ged` files with FamilyTree. The install folder can be changed.

## Features

- **Views:** Pedigree (up to 7 generations), Family, Tree, Name List, Descendants, Individual, Timeline, Relationship, Sources and Map
- **Names sidebar:** search, recent people, bookmarks, life summary, and births, marriages and deaths on this day
- **Multiple trees:** open up to four trees in tabs, and copy people between them
- **Search:** search the whole tree, or use advanced search with multiple conditions
- **Sources:** reusable sources with templates for common record types
- **Notes:** bold, italics, lists and spell check
- **Media:** attach photos, documents, sound and video to people and sources
- **Find duplicates:** compare and merge duplicate people
- **Places:** rename places, and set their positions on an offline map
- **Find problems:** check for impossible dates, unlikely ages and missing details
- **Reports:** family group sheet, pedigree chart, descendant list, narrative report, timeline and calendar. Print, or save as PDF, Word, Excel, HTML, EPUB or Markdown
- **Wall charts:** box, hourglass, bow tie and fan charts on one page, multiple sheets or one large PDF
- **Relationship calculator:** blood, half, step and in-law relationships between any two people
- **GEDCOM import and export:** opens GEDCOM files from other programs, saves as GEDCOM 7, and exports to GEDCOM 5.5.1
- **Private export:** hide living people, exclude private details, and choose which people and details to include
- **Automatic backups:** a dated backup is created in a `FamilyTree backups` folder each time a tree is saved
- **Full backup:** save a tree with its photos and files in one file, and restore it on any computer
- **Review changes:** compare each change with the saved tree before saving
- **Settings:** themes, UI scale, names, dates, folders, backups and startup options
- Undo and redo, recent files, printing and saving as PDF

## Your data

All data is stored on your computer, in the `.ged` file, its media folder and its backups folder. Nothing is uploaded.

## Building from source

Requires [Node.js](https://nodejs.org/) 22.12 or later.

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

[MIT](LICENSE)

The place names in `src/data` are from [GeoNames](https://www.geonames.org/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), selected and repacked. The map outlines are from [Natural Earth](https://www.naturalearthdata.com/) (public domain). The detailed coast, lakes, borders and roads (`src/data/detail.bin`) are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), made from their data with `tools/make-map-detail.js`, and that file is available under the same [Open Database License](https://opendatacommons.org/licenses/odbl/).
