/* oldplaces.js — where counties, countries and towns that have since changed were, for places.js. The place list has today's.
 * Every name is written the way `fold` in places.js leaves it: small letters, no accents or full stops, "saint" for "st".
 * test/places.test.js checks that everything these point to is in the list. */
'use strict';

const list = (s) => s.split(';').map(x => x.trim());

// Counties, and the districts of today that cover them. A place in any of those may have been in the county.
const COUNTIES = {
  GB: {
    bedfordshire: 'bedford;central bedfordshire;luton', berkshire: 'reading;slough;west berkshire;wokingham;bracknell forest;windsor and maidenhead;oxfordshire',
    buckinghamshire: 'buckinghamshire;milton keynes;slough', cambridgeshire: 'cambridgeshire;peterborough', cheshire: 'cheshire east;cheshire west and chester;stockport;trafford;tameside;manchester;wirral;halton;warrington',
    cumberland: 'cumbria', derbyshire: 'derbyshire;derby', devon: 'devon;plymouth;torbay', devonshire: 'devon;plymouth;torbay', dorset: 'dorset;bournemouth christchurch and poole',
    durham: 'county durham;darlington;gateshead;hartlepool;south tyneside;stockton on tees;sunderland', essex: 'essex;southend on sea;thurrock;greater london',
    gloucestershire: 'gloucestershire;south gloucestershire;bristol', hampshire: 'hampshire;southampton;portsmouth;isle of wight;bournemouth christchurch and poole', herefordshire: 'herefordshire',
    hertfordshire: 'hertfordshire;greater london;central bedfordshire', huntingdonshire: 'cambridgeshire;peterborough', kent: 'kent;medway;greater london',
    lancashire: 'lancashire;blackburn with darwen;blackpool;bolton;bury;halton;knowsley;liverpool;manchester;oldham;rochdale;salford;sefton;saint helens;tameside;trafford;warrington;wigan;cumbria',
    leicestershire: 'leicestershire;leicester', lincolnshire: 'lincolnshire;north lincolnshire;north east lincolnshire', middlesex: 'greater london;surrey;hertfordshire', london: 'greater london',
    northamptonshire: 'north northamptonshire;west northamptonshire;peterborough', northumberland: 'northumberland;newcastle upon tyne;north tyneside', nottinghamshire: 'nottinghamshire;nottingham',
    rutland: 'rutland', shropshire: 'shropshire;telford and wrekin', salop: 'shropshire;telford and wrekin', somerset: 'somerset;north somerset;bath and north east somerset;bristol',
    staffordshire: 'staffordshire;stoke on trent;dudley;sandwell;walsall;wolverhampton;birmingham', surrey: 'surrey;greater london', sussex: 'east sussex;west sussex;brighton and hove', 'east sussex': 'east sussex;brighton and hove',
    'east riding of yorkshire': 'east riding of yorkshire;kingston upon hull;york;north yorkshire',
    warwickshire: 'warwickshire;birmingham;coventry;solihull', westmorland: 'cumbria', wiltshire: 'wiltshire;swindon', worcestershire: 'worcestershire;dudley;sandwell;birmingham',
    yorkshire: 'north yorkshire;york;east riding of yorkshire;kingston upon hull;barnsley;bradford;calderdale;doncaster;kirklees;leeds;middlesbrough;redcar and cleveland;rotherham;sheffield;wakefield;oldham;stockton on tees',
    'west riding of yorkshire': 'barnsley;bradford;calderdale;doncaster;kirklees;leeds;north yorkshire;rotherham;sheffield;wakefield;oldham;york', 'north riding of yorkshire': 'north yorkshire;middlesbrough;redcar and cleveland;stockton on tees;york',
    'greater manchester': 'bolton;bury;manchester;oldham;rochdale;salford;stockport;tameside;trafford;wigan', merseyside: 'knowsley;liverpool;saint helens;sefton;wirral', 'west midlands': 'birmingham;coventry;dudley;sandwell;solihull;walsall;wolverhampton',
    'west yorkshire': 'bradford;calderdale;kirklees;leeds;wakefield', 'south yorkshire': 'barnsley;doncaster;rotherham;sheffield', 'tyne and wear': 'gateshead;newcastle upon tyne;north tyneside;south tyneside;sunderland',
    humberside: 'east riding of yorkshire;kingston upon hull;north lincolnshire;north east lincolnshire', cleveland: 'hartlepool;middlesbrough;redcar and cleveland;stockton on tees', avon: 'bath and north east somerset;bristol;north somerset;south gloucestershire',
    // Scotland
    aberdeenshire: 'aberdeenshire;aberdeen', angus: 'angus;dundee', forfarshire: 'angus;dundee', argyll: 'argyll and bute;highland', argyllshire: 'argyll and bute;highland', ayrshire: 'east ayrshire;north ayrshire;south ayrshire',
    banffshire: 'aberdeenshire;moray', berwickshire: 'scottish borders', bute: 'argyll and bute;north ayrshire', buteshire: 'argyll and bute;north ayrshire', caithness: 'highland', cromarty: 'highland', dumfriesshire: 'dumfries and galloway',
    dunbartonshire: 'east dunbartonshire;west dunbartonshire;argyll and bute;north lanarkshire', haddingtonshire: 'east lothian', edinburghshire: 'edinburgh;midlothian', midlothian: 'midlothian;edinburgh;scottish borders', 'east lothian': 'east lothian',
    'inverness shire': 'highland;eilean siar', invernessshire: 'highland;eilean siar', kincardineshire: 'aberdeenshire;aberdeen', kinrossshire: 'perth and kinross', kirkcudbrightshire: 'dumfries and galloway', lanarkshire: 'north lanarkshire;south lanarkshire;glasgow',
    linlithgowshire: 'west lothian;falkirk', 'west lothian': 'west lothian;falkirk;edinburgh', morayshire: 'moray;highland', elginshire: 'moray;highland', nairnshire: 'highland', orkney: 'orkney islands', peeblesshire: 'scottish borders', perthshire: 'perth and kinross;stirling;clackmannanshire',
    renfrewshire: 'renfrewshire;east renfrewshire;inverclyde;glasgow', 'ross and cromarty': 'highland;eilean siar', 'ross shire': 'highland;eilean siar', roxburghshire: 'scottish borders', selkirkshire: 'scottish borders', shetland: 'shetland islands', zetland: 'shetland islands',
    stirlingshire: 'stirling;falkirk;east dunbartonshire;north lanarkshire', sutherland: 'highland', wigtownshire: 'dumfries and galloway',
    // Wales
    brecknockshire: 'powys;blaenau gwent;merthyr tydfil', breconshire: 'powys;blaenau gwent;merthyr tydfil', caernarfonshire: 'gwynedd;conwy', caernarvonshire: 'gwynedd;conwy', carnarvonshire: 'gwynedd;conwy', cardiganshire: 'ceredigion',
    denbighshire: 'denbighshire;conwy;wrexham', flintshire: 'flintshire;denbighshire;wrexham', glamorgan: 'bridgend;caerphilly;cardiff;merthyr tydfil;neath port talbot;rhondda cynon taf;swansea;vale of glamorgan', glamorganshire: 'bridgend;caerphilly;cardiff;merthyr tydfil;neath port talbot;rhondda cynon taf;swansea;vale of glamorgan',
    merionethshire: 'gwynedd;denbighshire;conwy', monmouthshire: 'monmouthshire;newport;torfaen;blaenau gwent;caerphilly;cardiff', montgomeryshire: 'powys', radnorshire: 'powys', dyfed: 'carmarthenshire;ceredigion;pembrokeshire', clwyd: 'conwy;denbighshire;flintshire;wrexham', gwent: 'blaenau gwent;caerphilly;monmouthshire;newport;torfaen',
    // Northern Ireland
    antrim: 'antrim and newtownabbey;mid and east antrim;causeway coast and glens;belfast;lisburn and castlereagh', armagh: 'armagh city banbridge and craigavon;newry mourne and down', down: 'ards and north down;newry mourne and down;lisburn and castlereagh;armagh city banbridge and craigavon;belfast',
    fermanagh: 'fermanagh and omagh', londonderry: 'causeway coast and glens;derry city and strabane;mid ulster', derry: 'causeway coast and glens;derry city and strabane;mid ulster', tyrone: 'mid ulster;fermanagh and omagh;derry city and strabane',
  },
  IE: {
    cavan: 'an cabhan', longford: 'an longfort', offaly: 'uibh fhaili', 'kings': 'uibh fhaili', 'queens': 'laois', leix: 'laois', dublin: 'dublin;fingal;south dublin;dun laoghaire rathdown', galway: 'galway;galway city',
  },
};

// Usual short ways of writing counties
const SHORT = { beds: 'bedfordshire', berks: 'berkshire', bucks: 'buckinghamshire', cambs: 'cambridgeshire', derbys: 'derbyshire', glos: 'gloucestershire', hants: 'hampshire', herts: 'hertfordshire', hunts: 'huntingdonshire', lancs: 'lancashire',
  leics: 'leicestershire', lincs: 'lincolnshire', middx: 'middlesex', northants: 'northamptonshire', notts: 'nottinghamshire', oxon: 'oxfordshire', staffs: 'staffordshire', warks: 'warwickshire', wilts: 'wiltshire', worcs: 'worcestershire', yorks: 'yorkshire' };
COUNTIES.GB.oxon = 'oxfordshire';
for (const [short, county] of Object.entries(SHORT)) COUNTIES.GB[short] = COUNTIES.GB[short] || COUNTIES.GB[county];

// Old states and provinces, and the ones of today that cover them. Only for finding places: these are never suggested.
const REGIONS = {
  GB: { ulster: 'northern ireland' },
  DE: { baden: 'baden wurttemberg', wurttemberg: 'baden wurttemberg', westphalia: 'north rhine westphalia', westfalen: 'north rhine westphalia', mecklenburg: 'mecklenburg western pomerania', palatinate: 'rheinland pfalz', pfalz: 'rheinland pfalz' },
};
// Districts that the list has in Welsh or Irish, in a list that is otherwise in English
const ENGLISH = { 'Sir Powys': 'Powys', 'Uíbh Fhailí': 'Offaly', 'An Longfort': 'Longford', 'An Cabhán': 'Cavan' };

// Counties and regions that were made later, and when. Some took the name of something much older, which isn't meant here.
const CREATED = {
  'greater london': 1965, 'greater manchester': 1974, merseyside: 1974, 'south yorkshire': 1974, 'west yorkshire': 1974, 'north yorkshire': 1974, 'tyne and wear': 1974, 'west midlands': 1974,
  avon: 1974, cleveland: 1974, cumbria: 1974, humberside: 1974, 'hereford and worcester': 1974, clwyd: 1974, dyfed: 1974, gwent: 1974, gwynedd: 1974, powys: 1974, 'mid glamorgan': 1974, 'south glamorgan': 1974, 'west glamorgan': 1974,
  strathclyde: 1975, tayside: 1975, grampian: 1975, 'dumfries and galloway': 1975, 'scottish borders': 1975,
};
// Towns whose district of today takes in parts of several old counties: the one the town itself was in
const MAIN = {
  manchester: 'lancashire', salford: 'lancashire', bolton: 'lancashire', bury: 'lancashire', oldham: 'lancashire', rochdale: 'lancashire', wigan: 'lancashire', liverpool: 'lancashire', warrington: 'lancashire', stockport: 'cheshire',
  birmingham: 'warwickshire', coventry: 'warwickshire', dudley: 'worcestershire', wolverhampton: 'staffordshire', walsall: 'staffordshire', bristol: 'gloucestershire', peterborough: 'northamptonshire', glasgow: 'lanarkshire', aberdeen: 'aberdeenshire',
  dundee: 'angus', perth: 'perthshire', sheffield: 'yorkshire', cardiff: 'glamorgan', swansea: 'glamorgan', belfast: 'antrim',
};
// The same for more towns, by county: those in a district of today that isn't an old county
const TOWNS = {
  cumberland: 'carlisle;whitehaven;workington;penrith;maryport;cockermouth;cleator moor;egremont;millom;wigton;keswick;longtown;silloth;aspatria;alston;scotby',
  westmorland: 'kendal;windermere;appleby in westmorland;ambleside;arnside;milnthorpe;kirkby stephen;kirkby lonsdale',
  lancashire: 'barrow in furness;ulverston;dalton in furness;grange over sands;askam in furness;coniston;hawkshead;cartmel;widnes;ashton under lyne;droylsden;denton;stretford;urmston;chadderton;royton;failsworth;culcheth',
  yorkshire: 'saddleworth;uppermill;stocksbridge;thornaby on tees;yarm', durham: 'billingham;eaglescliffe;stockton on tees',
  cheshire: 'runcorn;hyde;stalybridge;dukinfield;sale;altrincham;bowdon;timperley;cheadle hulme;hazel grove;bramhall;bredbury;marple;lymm', worcestershire: 'halesowen;stourbridge;oldbury',
  staffordshire: 'brierley hill;kingswinford;west bromwich;smethwick;tipton;wednesbury', warwickshire: 'sutton coldfield',
  bedfordshire: 'dunstable;leighton buzzard;ampthill;biggleswade;flitwick;sandy;shefford;stotfold;arlesey;cranfield;potton;toddington;woburn', berkshire: 'abingdon;didcot;wantage;wallingford;faringdon',
  buckinghamshire: 'slough;colnbrook', hampshire: 'bournemouth;christchurch', dorset: 'poole;wimborne minster', denbighshire: 'wrexham;ruabon;chirk;coedpoeth;gresford;rossett;colwyn bay;abergele;llanrwst',
  caernarfonshire: 'llandudno;conwy;llanfairfechan;penmaenmawr;deganwy;bangor;caernarfon;bethesda;pwllheli;porthmadog', merionethshire: 'dolgellau;barmouth;bala;blaenau ffestiniog',
  montgomeryshire: 'newtown;welshpool;llanidloes;machynlleth', brecknockshire: 'brecon;builth wells;crickhowell;hay on wye;brynmawr', radnorshire: 'llandrindod wells;knighton;presteigne;rhayader',
  monmouthshire: 'ebbw vale;tredegar;abertillery;blackwood;risca;newbridge;abercarn;bedwas;rhymney', glamorgan: 'caerphilly;gelligaer;bargoed;merthyr tydfil;treharris',
  argyll: 'oban;campbeltown;dunoon;inveraray;tobermory;lochgilphead', bute: 'rothesay;brodick', dunbartonshire: 'helensburgh;cardross;bearsden;kirkintilloch;cumbernauld',
  dumfriesshire: 'dumfries;annan;lockerbie;moffat;langholm;sanquhar;gretna', kirkcudbrightshire: 'castle douglas;dalbeattie;kirkcudbright', wigtownshire: 'stranraer;newton stewart;whithorn',
  stirlingshire: 'falkirk;grangemouth;larbert;denny;stirling;bannockburn;bridge of allan;lennoxtown;kilsyth', perthshire: 'dunblane;callander;crieff;auchterarder;pitlochry;blairgowrie and rattray;coupar angus',
  'inverness shire': 'inverness;fort william;portree;kingussie;aviemore', nairnshire: 'nairn', caithness: 'thurso;wick', 'ross and cromarty': 'dingwall;invergordon;alness;ullapool;stornoway',
  sutherland: 'dornoch;golspie', ayrshire: 'irvine;kilwinning;saltcoats;ardrossan;largs;stevenston;kilbirnie;beith;dalry', lanarkshire: 'motherwell;airdrie;coatbridge;wishaw;bellshill;shotts',
  roxburghshire: 'hawick;jedburgh;kelso;melrose', selkirkshire: 'galashiels;selkirk', peeblesshire: 'peebles;innerleithen', berwickshire: 'duns;eyemouth;coldstream;lauder', banffshire: 'buckie;keith',
  tyrone: 'omagh;dungannon;cookstown;coalisland;strabane;castlederg;sion mills;dromore',
  down: 'dromore;newry;downpatrick;newcastle;warrenpoint;kilkeel;ballynahinch;castlewellan;dundonald;carryduff;moira;hillsborough;banbridge;rathfriland', fermanagh: 'enniskillen;lisnaskea',
  londonderry: 'coleraine;limavady;portstewart;magherafelt;maghera;dungiven;derry', antrim: 'lisburn;ballymoney;portrush;ballycastle', armagh: 'craigavon;portadown;lurgan;armagh;keady;tandragee',
  'west lothian': 'boness',
};
for (const [county, towns] of Object.entries(TOWNS)) for (const t of list(towns)) MAIN[t] = MAIN[t] ? MAIN[t] + ';' + county : county; // Dromore is in two

// Countries and colonies, and where they were: whole countries, or parts of one ("CA.08")
const COUNTRIES = {
  'british india': 'IN;PK;BD;MM', 'east indies': 'IN;ID', burma: 'MM', ceylon: 'LK', siam: 'TH', persia: 'IR', formosa: 'TW', abyssinia: 'ET', 'gold coast': 'GH', holland: 'NL', 'dutch east indies': 'ID', 'french indochina': 'VN;LA;KH',
  'irish free state': 'IE', eire: 'IE', 'republic of ireland': 'IE',
  ussr: 'RU;UA;BY;UZ;KZ;GE;AZ;LT;MD;LV;KG;TJ;AM;TM;EE', 'soviet union': 'RU;UA;BY;UZ;KZ;GE;AZ;LT;MD;LV;KG;TJ;AM;TM;EE', 'russian empire': 'RU;UA;BY;PL;LT;LV;EE;FI;MD;GE;AM;AZ',
  prussia: 'DE;PL;RU;LT', 'east prussia': 'PL;RU;LT', 'west prussia': 'PL', 'german empire': 'DE;PL;FR;RU;LT;DK', 'east germany': 'DE', 'west germany': 'DE', posen: 'PL', silesia: 'PL;CZ;DE', pomerania: 'PL;DE', hanover: 'DE',
  'austria hungary': 'AT;HU;CZ;SK;SI;HR;BA;PL;UA;RO;IT;RS', 'austrian empire': 'AT;HU;CZ;SK;SI;HR;PL;UA;RO;IT', bohemia: 'CZ', moravia: 'CZ', galicia: 'PL;UA', czechoslovakia: 'CZ;SK', yugoslavia: 'RS;HR;SI;BA;MK;ME;XK',
  'ottoman empire': 'TR;GR;BG;MK;AL;SY;LB;IL;PS;JO;IQ;CY', palestine: 'PS;IL', rhodesia: 'ZW', 'southern rhodesia': 'ZW', 'northern rhodesia': 'ZM', 'cape colony': 'ZA', natal: 'ZA', transvaal: 'ZA', 'orange free state': 'ZA',
  'upper canada': 'CA.08', 'canada west': 'CA.08', 'lower canada': 'CA.10', 'canada east': 'CA.10', 'province of canada': 'CA.08;CA.10', newfoundland: 'CA.05', 'north west territories': 'CA.01;CA.11;CA.03;CA.12;CA.13;CA.14',
  'van diemens land': 'AU.06', 'british north america': 'CA',
};

// Countries and states that once had more land than today, by code: where else a place "in" them may be. The county check doesn't doubt those.
const LARGER = {
  AT: 'HU;CZ;SK;SI;HR;BA;PL;UA;RO;IT;RS', HU: 'AT;SK;SI;HR;PL;UA;RO;RS', DE: 'PL;FR;RU;LT;DK;BE;CZ;AT', PL: 'UA;BY;LT;LV;DE;RU', RU: 'UA;BY;PL;LT;LV;EE;FI;MD;GE;AM;AZ;KZ;UZ;KG;TJ;TM;US', TR: 'GR;BG;MK;AL;SY;LB;IL;PS;JO;IQ;CY;RS;BA;RO;XK;ME',
  RO: 'MD;UA;BG', DK: 'DE;IS;NO;GL;FO;SE', SE: 'FI;NO;EE;LV;DE', NO: 'SE', FI: 'RU', IT: 'HR;SI;FR;GR', FR: 'IT;DE;DZ;CA;BE', NL: 'BE;ID;SR', BE: 'NL;DE;CD', ES: 'MX;CU;PH;PR;US', MX: 'US', CZ: 'SK;UA;PL', SK: 'CZ;UA;HU', GR: 'TR', LT: 'PL;BY;RU',
  'US.VA': 'US.WV;US.KY', 'US.MA': 'US.ME', 'US.NC': 'US.TN', 'US.GA': 'US.AL;US.MS', 'AU.02': 'AU.07;AU.04', // states: Victoria and Queensland were in New South Wales
  RS: 'HR;SI;BA;MK;ME;XK', IN: 'PK;BD;MM', PK: 'BD', CN: 'TW;HK;MO;MN', JP: 'KR;KP;TW;RU', IE: 'GB', GB: 'IE', ZA: 'NA', MY: 'SG', US: 'PH',
};

// Those of them that find looks through too, for a large town (see once in places.js). Not those with land overseas, where names are often the same.
const EMPIRES = ['RU', 'DE', 'AT', 'HU', 'PL', 'RO', 'TR'];
// Countries of the list that are also written as part of another
const TERRITORIES = { US: 'PR;VI;GU;MP' };

// Usual ways of writing countries that the list doesn't have
const ALSO = { usa: 'US', 'u s a': 'US', us: 'US', america: 'US', uk: 'GB', 'u k': 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB.ENG', scotland: 'GB.SCT', wales: 'GB.WLS', 'northern ireland': 'GB.NIR', 'republic of south africa': 'ZA' };

// Towns that took another name, or became part of another town
const RENAMED = { 'CA.08': { 'port arthur': 'thunder bay', 'fort william': 'thunder bay', berlin: 'kitchener', bytown: 'ottawa' } };

const split = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, list(v)]));
module.exports = { COUNTIES: Object.fromEntries(Object.entries(COUNTIES).map(([cc, o]) => [cc, split(o)])), CREATED, REGIONS: Object.fromEntries(Object.entries(REGIONS).map(([cc, o]) => [cc, split(o)])), ENGLISH, SHORT, EMPIRES, TERRITORIES: split(TERRITORIES), MAIN: split(MAIN), COUNTRIES: split(COUNTRIES), ALSO: split(ALSO), LARGER: split(LARGER), RENAMED };
