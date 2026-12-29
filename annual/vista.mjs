let serial = 0;
const times = (count, draw) => Array.from({length: count}, (_, i) => draw(i)).join('');
const noise = i => Math.sin(i * 43.18 + 7.24) * .5 + .5;
const path = (d, fill, opacity = 1) => `<path d="${d}" fill="${fill}" opacity="${opacity}"/>`;
const use = (id, x, y, scale = 1) => `<use href="#_${id}" transform="translate(${x} ${y}) scale(${scale})"/>`;
const gradient = (name, colors) => `<linearGradient id="_${name}" x2="0" y2="1">${colors.map(([offset, color]) => `<stop offset="${offset}%" stop-color="${color}"/>`).join('')}</linearGradient>`;

const clouds = `
  <path id="_wisp" d="M0 13c40-3 41-6 68-6l-24-2 66-1C132-7 196 6 221 7l66 3-99 4 22 3-90-4-48 3 6-2Z"/>
  <path id="_bird" d="M0 0Q11 2 14 9Q22 4 29 6Q21 6 14 12Q8 4 0 0"/>
  <pattern id="_grain" width="160" height="160" patternUnits="userSpaceOnUse">
    <filter id="_paper"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
    <rect width="160" height="160" filter="url(#_paper)"/>
  </pattern>`;

function sky(colors, sun, x = 1062, y = 425, r = 89) {
  return `<defs>${gradient('sky', colors)}
    <radialGradient id="_glow"><stop stop-color="#fff5c7" stop-opacity=".85"/><stop offset="1" stop-color="#fff8d6" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="1000" fill="url(#_sky)"/>
    <circle cx="${x}" cy="${y}" r="315" fill="url(#_glow)"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${sun}"/>
    <g class="v-clouds" fill="#fffadc" opacity=".58">
      ${use('wisp', 585, 323, 1.49)}${use('wisp', 700, 358, .68)}
      ${use('wisp', 1130, 266, 1.5)}${use('wisp', 1215, 308, .7)}
      ${use('wisp', 917, 411, .89)}${use('wisp', 1060, 427, 1.6)}
      ${use('wisp', -60, 440, 2.1)}${use('wisp', 362, 480, .78)}
    </g>`;
}

const birds = `<g fill="#203841">${use('bird', 856, 374, .7)}${use('bird', 886, 366, .47)}${use('bird', 840, 395, .4)}${use('bird', 812, 406, .28)}${use('bird', 903, 355, .29)}</g>`;

function ridge(color, points, roughness = 5, trees = 0) {
  const edge = [];
  let forest = '';
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i-1], [x1, y1] = points[i];
    const count = Math.ceil(Math.hypot(x1-x0, y1-y0)/4);
    for (let step = 0; step < count; step++) {
      const t = step/count, x = Math.round(x0+t*(x1-x0));
      const y = Math.round(y0+t*(y1-y0)+roughness*(noise(x)*.55+noise(x*.11)-.75));
      edge.push(x+' '+y);
      if (trees && step % 2 === 0) forest += use('pine', x, y + 6, (trees * (.25 + noise(x))).toFixed(2));
    }
  }
  return `<g fill="${color}"><path d="M0 1000L${edge.join(' ')} 1600 ${points.at(-1)[1]}V1000Z"/>${forest}</g>`;
}

const cabin = `
  <path d="M-20 1 1620 -545M-20 6 1620 -540" transform="translate(0 838)" fill="none" stroke="#1b3038" stroke-width="2.8"/>
  <g transform="translate(1020 493)">
    <g class="v-cabin">
      <g fill="#182931">
        <path d="M-19 6 18-6l1 7-35 12Zm12 5 7 11 3 17h-9l-2-17-7-10Z"/>
        <circle cx="-12" cy="3" r="4"/><circle cx="10" cy="-4" r="4"/>
        <path d="M-23 42v-6l7-1v-3h30l6 5 9 2 3 6-57 2Z"/>
        <path d="M-37 47q0-5 5-6l41-4 24 6 8 36-4 23-25 7-43-6-10-24Z"/>
      </g>
      <path d="M-35 45 9 40 14 104-31 99-39 79Z" fill="#e84b2a"/>
      <path d="M9 40 32 45 39 80 36 99 14 104Z" fill="#9c3025"/>
      <path d="M-34 51 7 47 10 77-37 78Zm47-4 17 4 6 27-20-1Z" fill="#143341"/>
      <path d="M-33 52 6 48 7 54-35 71Z" fill="#a5cbca"/>
      <path d="M-33 52 6 48 7 52-34 60Z" fill="#fee2b2"/>
      <path d="m-20 50 1 27m12-28 2 28m28-27 4 28" stroke="#202832" stroke-width="3"/>
      <path d="m-37 82 48 1m-47 3 47 1" stroke="#ffe0a2" stroke-width="2"/>
      <path d="m16 83 21-1" stroke="#e99f69" stroke-width="3"/>
      <path d="m-32 99 45 5 23-5-1 5-22 6-44-6Z" fill="#10242c"/>
    </g>
  </g>`;

function summit() {
  return `<defs>
    <path id="_pine" d="m0 0-1-12-7 2 4-5-9 2 8-9-5 2 7-12-5 3 6-12-3 2 6-20 5 19-3-1 6 12-4-1 6 11-6-3 8 9-7-1 3 4-8-2L2 0Z"/>
    ${gradient('jade', [[0,'#386367'],[85,'#85a19a']])}
    ${gradient('depth', [[0,'#153e43'],[80,'#071d29']])}
    </defs>
    ${sky([[0,'#fff5d9'],[28,'#ffe2b7'],[46,'#ffb477'],[60,'#ffcf94']], '#f45135')}
    ${birds}
    ${ridge('#e49b77', [[0,473],[125,504],[253,462],[411,537],[495,490],[531,505],[650,447],[718,482],[803,426],[850,463],[890,455],[953,481],[1036,454],[1082,471],[1147,425],[1184,437],[1267,392],[1313,438],[1373,404],[1466,483],[1600,416]], 9)}
    ${ridge('#b78472', [[0,545],[90,483],[230,528],[355,493],[407,510],[566,553],[625,478],[715,531],[741,520],[774,475],[806,483],[825,454],[848,460],[873,526],[944,565],[1006,504],[1030,494],[1045,527],[1165,479],[1200,452],[1214,457],[1226,430],[1270,414],[1300,520],[1398,445],[1500,390],[1600,429]], 9)}
    ${ridge('#7d7970', [[0,515],[64,559],[191,580],[216,544],[279,540],[334,593],[453,629],[545,542],[685,610],[727,555],[762,552],[784,497],[815,481],[831,495],[844,574],[884,600],[917,542],[930,547],[943,589],[997,629],[1110,536],[1135,465],[1152,454],[1169,464],[1190,513],[1233,500],[1262,460],[1307,473],[1355,556],[1458,498],[1557,513],[1600,469]], 8)}
    <g fill="#ffd7a3" opacity=".63">${use('wisp',85,536,2.2)}${use('wisp',645,540,1.9)}${use('wisp',944,581,1.5)}</g>
    ${ridge('url(#_jade)', [[0,551],[157,482],[191,492],[248,600],[288,563],[348,607],[411,597],[452,645],[571,614],[654,644],[719,589],[764,613],[813,554],[843,569],[873,644],[930,663],[984,706],[1080,655],[1112,568],[1140,559],[1166,523],[1194,438],[1206,426],[1220,447],[1232,425],[1244,432],[1283,544],[1332,466],[1355,480],[1447,529],[1528,405],[1600,424]], 8, .26)}
    ${path('M1198 446 1208 447 1187 555 1190 515 1168 561ZM1234 443 1243 439 1253 514 1236 490 1231 542ZM1123 578 1131 568 1127 602 1095 662Z', '#f7be87', .45)}
    <g fill="#ffdfae" opacity=".61">${use('wisp',489,634,2.2)}${use('wisp',905,676,1.48)}${use('wisp',1070,708,1.1)}</g>
    ${cabin}
    ${ridge('#235258', [[0,603],[118,653],[255,673],[344,701],[436,638],[493,659],[624,517],[668,558],[675,592],[730,599],[801,684],[897,729],[949,739],[1025,773],[1107,719],[1133,649],[1158,679],[1204,595],[1274,482],[1367,617],[1443,629],[1600,533]], 9, .69)}
    ${ridge('url(#_depth)', [[0,540],[160,616],[244,635],[406,760],[534,759],[675,683],[770,706],[874,771],[1045,841],[1160,810],[1248,721],[1325,693],[1493,689],[1600,603]], 10, 1.48)}
    ${ridge('#071d29', [[0,658],[150,733],[224,720],[506,816],[734,772],[848,840],[914,855],[1020,893],[1237,822],[1382,803],[1509,732],[1600,721]], 9, 1.93)}`;
}

function city(y, ink, height, windows) {
  let x = 0, buildings = '';
  for (let i = 0; x < 1600; i++) {
    const w = Math.round(21+noise(i*8)*38), h = Math.round(height*(.28+noise(i+height)*.72));
    const antenna = i % 4 === 1 ? 'h8v-8h7v-20h2v20h4v8' : '';
    buildings += path(`M${x} ${y}v-${h}${antenna}H${x+w}V${y}Z`, ink);
    if (windows) {
      let lights = '';
      for (let row=0; row<h/10-1; row++) {
        const col = Math.floor(noise(i*2+row*6)*(w-11));
        lights += `M${x+4+col} ${y-h+row*10+8}h5v3h-5Z`;
      }
      buildings += path(lights, '#ffdb91', noise(i)*.67+.26);
    }
    x += w;
  }
  return buildings;
}

function water(y) {
  return `<defs>${gradient('sea', [[0,'#487781'],[38,'#1d4b5c'],[77,'#0c2232'],[100,'#081622']])}</defs>
    <rect y="${y}" width="1600" height="${1000-y}" fill="url(#_sea)"/>
    <g class="v-reflection" style="--offset:6px">
      ${times(125,i=>path(`M${Math.round(noise(i)*1600)} ${Math.round(y+noise(i*5)**2*238)}h${Math.round(4+noise(i+23)*90)}v2h-52Z`, '#c4e3df', .20))}
      ${times(85,i=>path(`M${Math.round(994+noise(i*3)*153)} ${Math.round(y+noise(i*2)**3*177)}h${Math.round(12+noise(i+53)*42)}v2h-29Z`, '#ffce80', .68))}
    </g>`;
}

function harbor() {
  const y = 602;
  return `${sky([[0,'#fff5dc'],[29,'#fad7bd'],[49,'#ed958a'],[60,'#ffb672']], '#fff7b2', 1080, 478, 78)}
    ${birds}
    ${ridge('#b47681', [[0,455],[120,477],[178,452],[403,522],[560,474],[612,485],[770,408],[852,476],[914,473],[1025,558],[1118,538],[1220,447],[1359,422],[1424,375],[1600,396]], 6)}
    ${city(y,'#886378',114,false)}
    ${city(y,'#554861',94,false)}
    <path d="M854 600V408l6-17v-9h11v9l6 17v192Zm85 0V442l12-15 17 10v163Zm185 0V471l14-10v-67l9 15v191Zm86 0V333l36-6v273Z" fill="#584154"/>
    <path d="M955 442v150m-10-144v144m17-143v143m167-116v119m11-185v185m76-255 22 185m-23-104 23-61m-23 157 23-60" stroke="#f7b76b" opacity=".8" fill="none" stroke-width="2"/>
    <path d="M893 600V379l20 20v40l13 16v145Zm282 0V384q2-36 17-44q14 14 15 44v216Z" fill="#28384d"/>
    <path d="M894 356v28l17 48-15 29 15 42m0-122v51m270-53v199m7-215v214m7-208v208m7-191v185" fill="none" stroke="#f9d1a2" stroke-width="1.7"/>
    ${city(y,'#182c42',99,true)}
    ${water(y)}
    <g class="v-ferry" style="--offset:-83px">
      <g transform="translate(1010 659)">
        <path d="M-237 12-36 7l15 5h47l32-2h49l16 2-187 3Z" fill="#f3ebba"/>
        <path d="M-83-10 89-11 71 11H-68Z" fill="#0c2530"/>
        <path d="M-44-11v-17h11v-14h7v-18h4v18h31v13h19l21 18Z" fill="#142635"/>
        <path d="M-69-30H55l19 18H-67ZM-38-44h58l8 14h-64Z" fill="#fff0c4"/>
        <path d="M-64-21H60M-32-37h48" stroke="#1b494d" stroke-width="9" stroke-dasharray="7 3"/>
        <path d="M-85-12H89" stroke="#eb5a38" stroke-width="5"/>
        <path d="M-58-34H45" stroke="#b8422f" stroke-width="4"/>
        <path d="M90-5q3 10 24 11H77Z" fill="#e1dec0"/>
      </g>
    </g>
    ${path('M0 723 374 794 579 785 910 842 1287 811 1600 729V1000H0Z','#081c2c')}`;
}

function rail() {
  const carriage = `<rect width="201" height="51" rx="6" fill="#fdf1ce"/>
    <path d="M1 37H201" stroke="#dc5837" stroke-width="8"/>
    <path d="M17 20H188" stroke="#1c4051" stroke-width="14" stroke-dasharray="16 4"/>
    <path d="M30 46V7h22v39m96 0V7h22v39" fill="none" stroke="#54717b" stroke-width="2"/>
    <path d="M13 54H185" stroke="#122d42" stroke-width="8"/>`;
  return `${sky([[0,'#e1f1ef'],[27,'#f9ead8'],[50,'#ffb780'],[61,'#fee9ae']], '#ffffc9', 1058, 460, 92)}
    ${birds}
    ${ridge('#b49389', [[0,470],[330,528],[505,462],[689,534],[786,487],[875,523],[1016,544],[1144,504],[1259,500],[1349,473],[1600,514]], 6)}
    ${city(620,'#867782',122,false)}${city(620,'#445765',84,true)}
    ${water(620)}
    <defs><g id="_car">${carriage}</g></defs>
    <path d="M0 523H1600M0 503H1600" stroke="#233d4a" stroke-width="2"/>
    ${times(8,i=>`<path d="M${i*225} 583v-95h5v95Zm5-85h45l-45 19" fill="#233d4a" stroke="#233d4a" stroke-width="2"/>`)}
    <g class="v-train">
      ${times(11,i=>use('car', i*204, 530))}
      <g transform="translate(2244 530)">
        <path d="M0 0H43Q68 0 79 13L135 42Q143 51 129 51H0Z" fill="#fef4d4"/>
        <path d="M1 32H89L134 42H1Z" fill="#dc5837"/>
        <path d="M13 13H29V27H13ZM45 13H80L106 27H57Z" fill="#1c4051"/>
      </g>
    </g>
    <g fill="#17303f"><path d="M0 583H1600V606H0Z"/>
    ${times(8,i=>`<path d="M0 604h165l-61 16-8 109H70l-7-109Z M57 730h51l18 3H40Zm7 7h34l-7 3H59Z" transform="translate(${i*240-60} 0)"/>`)}
    </g>
    ${path('M0 695 426 736 717 751 1027 797 1225 755 1600 724V1000H0Z','#123143')}
    ${path('M0 738 712 768 912 836 1225 790 1600 778V1000H0Z','#091f2c')}`;
}

function flight() {
  return `${sky([[0,'#b3d5da'],[24,'#f7e8d2'],[43,'#ffac80'],[51,'#f58059'],[58,'#b96561']], '#ffface', 968, 441, 58)}
    <defs>
      ${gradient('metal', [[0,'#ffe9b2'],[45,'#ffd9a1'],[68,'#b59898'],[100,'#536681']])}
      ${gradient('dusk', [[0,'#bc7280'],[32,'#634f6c'],[70,'#203346'],[100,'#081826']])}
    </defs>
    <rect y="524" width="1600" height="476" fill="url(#_dusk)"/>
    <g fill="#ffda9d" opacity=".53" class="v-clouds">
      ${times(34,i=>use('wisp', Math.floor(noise(i)*1750-200), Math.floor(497+noise(i*2.7)*130), (.5+noise(i*6)).toFixed(2)))}
    </g>
    <g transform="translate(-65 0)">
    <path d="M-40 632 1100 503 1182 333l13-6-44 236L1063 615 0 934Z" fill="#18344d"/>
    <path d="M-40 626 1100 500l82-167 8-4-52 217L0 866Z" fill="url(#_metal)"/>
    <path d="m1100 500 82-167 12-5-49 199Z" fill="#df482f"/>
    <path d="M0 866 1138 546 1097 580 0 923Z" fill="#243d55"/>
    <path d="M0 824 1138 534M0 741 1100 514M657 558l173 75m-3-93 124 59m-13-72 97 49" stroke="#735764" stroke-width="1.7" fill="none"/>
    <path d="M601 726 839 653l-143 64-43 9Zm334-105 116-36-80 42-38 2Z" fill="#17283c"/>
    <path d="M0 626 1100 500 1182 333" stroke="#fff4be" stroke-width="4" fill="none"/>
    </g>
    <path d="M0 758 Q240 844 438 877T1600 848V1000H0Z" fill="#0b1d2b" opacity=".8"/>`;
}

const scenes = {summit, harbor, rail, sky: flight};

export function vista(kind) {
  const draw = Object.hasOwn(scenes, kind) ? scenes[kind] : summit;
  const prefix = 'vista' + ++serial + '-';
  const content = `<defs>${clouds}</defs>${draw()}<rect class="v-grain" width="1600" height="1000" fill="url(#_grain)"/>`;
  return `<div class="vista" aria-hidden="true"><svg viewBox="0 0 1600 1000" focusable="false">${content.replaceAll('_', prefix)}</svg></div>`;
}
