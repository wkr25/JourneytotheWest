import { createWorkspaceApi } from './workspace-api.js?v=access-code';
import { pointPhotos } from './point-covers/photos.js?v=point-covers-v06';

const config = window.HANDBOOK_CONFIG;
const api = config?.url && config.publicKey
  ? createWorkspaceApi({ ...config, url: config.url.replace(/\/+$/, '') })
  : null;
const $ = id => document.getElementById(id);
const status = $('connectionStatus');
const dialog = $('workspaceDialog');
const pointDialog = $('pointDialog');
const pointGrid = $('pointGrid');
const pointsByKey = new Map();
const blank = () => ({ records: [], files: [], messages: [] });
let workspace = blank();
let member;
let refresh;
let edit;
let openPointKey;
let replyTo = null;
let toastTimer;

const progress = ['未开始', '进行中', '待反馈', '已完成'];
const visitDateOptions = ['未确定', ...Array.from({ length: 12 }, (_, index) => {
  const day = String(index + 19).padStart(2, '0');
  return '1.' + day;
}), '其他日期'];
const visitPeriodOptions = ['未确定', '上午', '下午', '晚上', '全天'];
const pointRegionGroups = [
  { key: 'milan', title: 'Milan 与 Lombardy' },
  { key: 'termoli', title: 'Termoli 与 Molise' },
  { key: 'rome', title: 'Rome 与 Lazio' },
  { key: 'barcelona', title: 'Barcelona 与 Catalonia' },
];
const pointTierGroups = [
  { key: 'international', title: '国际组织' },
  { key: 'regional', title: '大型地方组织' },
  { key: 'academic-public', title: '大学和政府机关' },
  { key: 'field', title: '农庄与公园' },
];
const pointProgressGroups = [
  { key: 0, title: '确认到访' },
  { key: 1, title: '外联成功但未确认到访' },
  { key: 2, title: '外联联系中' },
  { key: 3, title: '确认不到访' },
];
let pointSortMode = 'region';
const outputs = [...document.querySelectorAll('#outputs [data-output-category]')].map(card => ({
  category: card.dataset.outputCategory,
  number: card.querySelector('.output-index').textContent,
  title: card.querySelector('h3').textContent,
  description: card.querySelector('.output-desc').textContent,
}));
const names = { route: '行程', point: '点位', task: '任务', output: '成果' };
const field = (key, label, type = 'text', options) => ({ key, label, type, options });
const forms = {
  route: [
    field('date', '目的地调研日期'), field('origin', '出发地（英文）'), field('location', '目的地（英文）'),
    field('transport', '交通方式'), field('departure', '出发时间（当地时间）'),
    field('arrival', '抵达时间（当地时间）'), field('duration', '预计耗时'),
  ],
  point: [
    field('name', '点位名称'), field('visitDate', '到访日期', 'select', visitDateOptions),
    field('pointRegion', '所属地区', 'select', ['请选择地区', ...pointRegionGroups.map(group => group.title)]),
    field('pointTier', '点位层次', 'select', pointTierGroups.map(group => group.title)),
    field('visitPeriod', '到访时段', 'select', visitPeriodOptions),
    field('visitDateCustom', '其他日期（选“其他日期”时填写）'),
    field('location', '地点'), field('contact', '联系方式', 'textarea'),
    field('owner', '外联负责人', 'select', ['未分配', '孟特拉', '雷壬午', '贾志俊', '秦子涵']),
    field('direction', '对应研究方向'), field('description', '点位介绍', 'textarea'),
    field('research', '计划调研方向', 'textarea'),
    field('outreachStatus', '外联状态', 'select', ['待确定', '联系中', '已外联成功']),
    field('outreach', '当前外联进展', 'textarea'),
    field('visitDecision', '到访安排', 'select', ['待确认', '已确认到访', '确认不到访']),
    field('resourceLinks', '官网与资料链接（名称 | HTTPS 链接，每行一条）', 'textarea'),
    field('coverPhoto', '封面照片 HTTPS 地址（可选）', 'url'),
  ],
  task: [field('task', '当前任务', 'textarea'), field('status', '完成进度', 'select', progress)],
  output: [field('name', '成果名称'), field('location', '点位 / 展示地点'), field('description', '主要内容', 'textarea'), field('group', '负责小组及负责人'), field('status', '推进状态', 'select', ['未开始', '资料收集', '制作中', '待交接', '已完成']), field('date', '计划完成时间'), field('handoff', '交接或合作对象'), field('handoffDate', '交接时间'), field('link', '文件位置或发布链接'), field('implementation', '实施 / 发布情况', 'textarea'), field('followup', '回访或反馈记录（时间、对象、成效）', 'textarea')],
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function toast(text) {
  const notification = $('toast');
  (pointDialog.open ? pointDialog : document.body).append(notification);
  notification.textContent = text;
  notification.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => notification.classList.remove('show'), 4200);
}

function visibility() {
  const signedIn = Boolean(member);
  document.querySelectorAll('[data-members-only]').forEach(el => { el.hidden = !signedIn; });
  document.querySelectorAll('[data-public-preview]').forEach(el => { el.hidden = signedIn; });
  $('boardNav').hidden = !signedIn;
  $('loginButton').hidden = signedIn || !api;
  $('logoutButton').hidden = !signedIn;
  $('messageSignature').hidden = !signedIn || !api.isCodeSession();
  $('refreshButton').hidden = !signedIn;
  $('workspaceBar').hidden = !signedIn && Boolean(api);
  if (!signedIn) status.textContent = api
    ? '公开手册可直接浏览。队员输入支队的访问码后可参与协作。'
    : '当前可在线阅读手册。队内登录和协作待开通。';
}

function readableTime(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

function filesFor(record) {
  const files = workspace.files.filter(file => file.record_id === record.id);
  return '<div class="record-files">' + (files.length
    ? '<ul>' + files.map(file =>
      '<li><button class="text-button" type="button" data-file="' + esc(file.id) + '">下载 · ' + esc(file.filename) + '</button> <small>' +
      esc(readableTime(file.created_at)) + '</small></li>').join('') + '</ul>'
    : '<p class="upload-name">暂无附件</p>') +
    '<label class="button ghost file-button">上传附件<input type="file" data-upload="' + esc(record.id) + '" multiple></label></div>';
}

function editButton(record, label = '编辑') {
  return '<button class="text-button" type="button" data-edit="' + esc(record.id) + '">' + esc(label) + '</button>';
}

const routeStops = [...document.querySelectorAll('#route tbody[data-route-defaults] tr')].map(row => ({
  location: row.querySelector('th').textContent,
  date: row.querySelector('[data-date]').textContent,
  origin: row.querySelector('[data-origin]').textContent,
  transport: row.querySelector('[data-transport]').textContent,
  departure: row.querySelector('[data-departure]').textContent,
  arrival: row.querySelector('[data-arrival]').textContent,
}));

const pendingValues = new Set([undefined, null, '', '待定', '待确定', '待补充']);
const valueOrDefault = (value, fallback = '') => pendingValues.has(value) ? fallback : value;
const formerRouteDates = {
  Milan: '1 月 18–22 日',
  Termoli: '1 月 22–23 日',
  Rome: '1 月 23–25 日',
  Barcelona: '1 月 25–29 日',
};

function routeDetails(payload) {
  const hasDetails = ['transport', 'departure', 'arrival', 'duration', 'activity', 'group', 'next']
    .some(key => !pendingValues.has(payload[key])) ||
    valueOrDefault(payload.date) !== '' && payload.date !== formerRouteDates.Barcelona ||
    valueOrDefault(payload.origin) !== '' && payload.origin !== 'Italy';
  const formerNames = {
    '米兰': 'Milan', '罗马': 'Rome', '泰尔莫利': 'Termoli', '加泰罗尼亚': 'Catalonia', '加泰罗尼亚大区': 'Catalonia',
    '意大利另一座城市': hasDetails ? 'Italy (city TBD)' : 'Rome',
    '巴塞罗那': 'Barcelona', '北京': 'Beijing',
    'Catalonia': hasDetails ? 'Catalonia' : 'Barcelona',
  };
  const location = Object.hasOwn(formerNames, payload.location) ? formerNames[payload.location] : payload.location;
  const stop = routeStops.find(stop => stop.location === location);
  const origin = payload.origin === 'Italy' && !hasDetails ? '' : payload.origin;
  const date = payload.date === formerRouteDates[location] ? '' : payload.date;
  return {
    ...payload,
    location,
    date: valueOrDefault(date, stop?.date),
    origin: valueOrDefault(origin, stop?.origin),
    transport: valueOrDefault(payload.transport, stop?.transport),
    departure: valueOrDefault(payload.departure, stop?.departure),
    arrival: valueOrDefault(payload.arrival, stop?.arrival),
  };
}

function renderSchedule(records) {
  const items = records.map(record => ({ record, details: routeDetails(record.payload) }));
  const knownStops = new Set(items.map(({ details }) => details.location));
  items.push(...routeStops.filter(stop => !knownStops.has(stop.location)).map(details => ({ details })));
  const stopOrder = new Map(routeStops.map((stop, index) => [stop.location, index]));
  items.sort((a, b) => (stopOrder.get(a.details.location) ?? routeStops.length) -
    (stopOrder.get(b.details.location) ?? routeStops.length));
  $('scheduleRows').innerHTML = items.map(({ record, details: p }) => {
    const operation = record ? editButton(record) :
      '<button class="text-button" type="button" data-route-stop="' + esc(p.location) + '">编辑</button>';
    const td = value => '<td>' + esc(value || '待确定') + '</td>';
    const times = p.departure || p.arrival ? (p.departure || '待确定') + ' / ' + (p.arrival || '待确定') : '';
    return '<tr>' + td(p.date) + td(p.origin) + '<th scope="row" lang="en">' + esc(p.location) + '</th>' +
      td(p.transport) + td(times) + td(p.duration) + '<td>' + operation + '</td></tr>';
  }).join('');
}

const ownerProfiles = {
  meng: { name: '孟特拉', image: 'owner-meng.webp' },
  lei: { name: '雷壬午', image: 'owner-lei.webp' },
  jia: { name: '贾志俊', image: 'owner-jia.webp' },
  qin: { name: '秦子涵', image: 'owner-qin.webp' },
};
const pointEntries = [...document.querySelectorAll('#pointCatalogue .point-source-bank [data-point-key]')]
  .map(card => {
    const name = card.querySelector('.point-title').textContent;
    return {
      aliases: card.dataset.aliases.toLowerCase().split('|'),
      coverTitle: card.dataset.aliases.split('|')[0],
      links: [...card.querySelectorAll('.point-sources a')],
      research: card.querySelector('.point-research')?.textContent.replace(/^本轮调研：\s*/, ''),
      sortName: card.dataset.sortName || name,
      payload: {
        catalogueKey: card.dataset.pointKey,
        pointRegion: pointRegionGroups.find(group => group.key === card.dataset.region)?.title,
        pointTier: pointTierGroups.find(group => group.key === card.dataset.tier)?.title,
        name,
        location: card.querySelector('.point-location').textContent,
        direction: card.querySelector('.point-direction').textContent,
        description: card.querySelector('.point-desc').textContent,
        research: card.querySelector('.point-research')?.textContent.replace(/^本轮调研：\s*/, '') || '',
        outreachStatus: card.querySelector('.status').textContent,
        contact: card.dataset.contact || [...(card.querySelector('.point-contact')?.childNodes || [])]
          .map(node => node.nodeName === 'BR' ? '\n' : node.textContent).join('').trim(),
        resourceLinks: [...card.querySelectorAll('.point-sources a')]
          .map(link => link.textContent.trim() + ' | ' + link.href).join('\n'),
        owner: card.dataset.owner,
        visitDecision: card.dataset.visitDecision ||
          (card.querySelector('.status').textContent === '已外联成功' && card.dataset.pointKey === 'adi'
            ? '已确认到访' : '待确认'),
        visitDate: card.dataset.visitDate || '',
      },
    };
  });
const pointDefaults = pointEntries;
const pointNameOrder = new Intl.Collator('en', { sensitivity: 'base' });

function pointProgress(point) {
  if (point.visitDecision === '确认不到访') return 3;
  if (point.visitDecision === '已确认到访') return 0;
  return point.outreachStatus === '已外联成功' ? 1 : 2;
}

function visitTimeOrder(value) {
  const date = String(value ?? '').trim().match(/^(?:(\d{4})\s*[-./年]\s*)?(\d{1,2})\s*[-./月]\s*(\d{1,2})(?!\d)\s*日?\s*(.*)$/);
  if (!date) return Infinity;
  const [, yearText, monthText, dayText, time] = date;
  const year = Number(yearText || 2027);
  const month = Number(monthText);
  const day = Number(dayText);
  const midnight = new Date(Date.UTC(year, month - 1, day));
  if (midnight.getUTCMonth() !== month - 1 || midnight.getUTCDate() !== day) return Infinity;

  const period = time.match(/^(上午|下午|晚上|全天)/)?.[1];
  const periodStart = { 全天: 0, 上午: 6 * 60, 下午: 12 * 60, 晚上: 18 * 60 };
  const clock = time.match(/^(?:T|上午\s*|下午\s*|晚上\s*)?(\d{1,2}):(\d{2})(?!\d)/);
  let minutes = periodStart[period] ?? 24 * 60 - 1;
  if (clock && Number(clock[1]) < 24 && Number(clock[2]) < 60) {
    let hour = Number(clock[1]);
    if ((period === '下午' || period === '晚上') && hour < 12) hour += 12;
    minutes = hour * 60 + Number(clock[2]);
  }
  return midnight.getTime() + minutes * 60000;
}

function groupedPoints(items) {
  const progressOnly = pointSortMode === 'progress';
  const byRegion = pointSortMode === 'region';
  const groups = progressOnly ? pointProgressGroups : byRegion
    ? [...pointRegionGroups, { title: '地区待分配' }]
    : pointTierGroups;
  const groupKey = point => {
    if (progressOnly) return pointProgress(point);
    if (!byRegion) return pointTierGroups.find(group => group.title === point.pointTier)?.key ?? 'field';
    return pointRegionGroups.find(group => group.title === point.pointRegion)?.key;
  };
  return groups.map(group => ({
    ...group,
    items: items.filter(item => groupKey(item.point) === group.key).sort((a, b) => {
      const order = !progressOnly ? pointProgress(a.point) - pointProgress(b.point)
        : group.key === 0 ? visitTimeOrder(a.point.visitDate) - visitTimeOrder(b.point.visitDate) : 0;
      return order || pointNameOrder.compare(a.sortName, b.sortName);
    }),
  }))
    .filter(group => group.key !== undefined || group.items.length);
}

function pointMatches(record, defaults) {
  const { name, catalogueKey } = record.payload;
  if (catalogueKey) return catalogueKey === defaults.payload.catalogueKey;
  const normalized = (name ?? '').trim().toLowerCase();
  return normalized !== '' && defaults.aliases.some(alias => normalized === alias ||
    normalized.startsWith(alias + ' ') || normalized.startsWith(alias + '（') ||
    normalized.startsWith(alias + '(') || (alias === '粮农组织' && normalized.startsWith(alias)));
}

function pointDetails(record, defaults) {
  const current = record?.payload ?? {};
  const initial = defaults?.payload ?? {};
  const preferred = key => valueOrDefault(current[key], initial[key]);
  const savedDetails = !initial.catalogueKey || Number(current.pointDetailsVersion) >= 2;
  const visitDecision = current.visitDecision ?? (current.confirmed ? '已确认到访' :
    initial.visitDecision || '待确认');
  return {
    ...initial, ...current,
    pointRegion: current.pointRegion || initial.pointRegion,
    pointTier: current.pointTier || initial.pointTier || '农庄与公园',
    catalogueKey: initial.catalogueKey ?? current.catalogueKey,
    name: current.name === '粮农组织相关机构或展厅' || current.name === '清华大学米兰基地'
      ? initial.name ?? current.name : current.name ?? initial.name,
    location: savedDetails ? preferred('location') : initial.location || current.location,
    contact: savedDetails ? preferred('contact') : initial.contact || current.contact,
    direction: savedDetails ? preferred('direction') : initial.direction || current.direction,
    description: savedDetails ? preferred('description') : initial.description ||
      String(current.description ?? '').replace(/^\s*已建立联系[，。.]\s*/, ''),
    research: savedDetails ? (current.research ?? initial.research) : initial.research ?? current.research,
    resourceLinks: savedDetails ? (current.resourceLinks ?? initial.resourceLinks) : initial.resourceLinks ?? current.resourceLinks,
    owner: current.owner || initial.owner,
    visitDecision,
    visitDate: preferred('visitDate') || '未确定',
    confirmed: visitDecision === '已确认到访',
    outreachStatus: initial.catalogueKey === 'adi' && !current.catalogueKey
      ? '已外联成功'
      : current.outreachStatus || (current.confirmed ? '已外联成功' : initial.outreachStatus),
  };
}

function pointPhotoUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function pointBadges(p) {
  const badge = (text, complete, style = complete ? 'status-success' : 'status-pending') =>
    '<span class="status ' + style + '">' +
    (complete ? '<span aria-hidden="true">✓</span>' : '<span aria-hidden="true">○</span>') + esc(text) + '</span>';
  const outreach = p.outreachStatus === '联系中' ? '外联联系中' : p.outreachStatus || '待确定';
  const visit = p.visitDecision === '确认不到访'
    ? '<span class="status status-declined"><span aria-hidden="true">×</span>确认不到访</span>'
    : badge(p.visitDecision === '已确认到访' ? '已确认到访' : '到访待确认', p.visitDecision === '已确认到访');
  return '<span class="point-badges">' +
    badge(outreach === '待确定' ? '外联待确定' : outreach, outreach === '已外联成功',
      outreach === '外联联系中' ? 'status-contacting' : undefined) +
    visit + '</span>';
}

function pointOwnerBadge(ownerKey) {
  const owner = ownerProfiles[ownerKey];
  return owner ? '<span class="point-owner" role="img" aria-label="外联负责人：' + esc(owner.name) +
    '"><img src="point-covers/' + esc(owner.image) + '" alt=""></span>' : '';
}

function ownerKeyFromName(value) {
  return Object.entries(ownerProfiles).find(([, profile]) => profile.name === value)?.[0] || value;
}

function parsePointResourceLinks(value) {
  return String(value ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).flatMap(line => {
    const separator = line.lastIndexOf(' | ');
    if (separator <= 0) return [];
    const label = line.slice(0, separator).trim();
    const href = line.slice(separator + 3).trim();
    try {
      const url = new URL(href);
      return label && url.protocol === 'https:' ? [{ label, href: url.href }] : [];
    } catch {
      return [];
    }
  });
}

function cleanPointContact(value) {
  const sourceLabels = /^(?:官网|协会官网|政府官网|联系页|联系方式|堆肥项目|市场介绍|罗马办公室|总部联系页|MuNe 预约|Rebecco Farm|Oltrepò 联系页|合作社介绍|ADI 档案|酒店官网|市场联系|专业参访|园区官网|预约联系|研究网络联系页|CatCentral 项目介绍|Cal Rural 项目官网|本地农民通道|果蔬中央市场|地方产业与饮食文化|2021–2025 创新成果)$/i;
  return String(value ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => {
    if (sourceLabels.test(line)) return false;
    return true;
  }).map(line => line.replace(/\s*(?:\/|·)\s*(?:官网|联系页|市场介绍|罗马办公室|协会官网|政府官网|ADI 档案|合作社介绍|专业参访|预约联系)$/i, '').trim())
    .filter(Boolean).join('\n');
}

function pointResourceIcon(link) {
  return '<a class="point-resource-icon" href="' + esc(link.href) +
    '" target="_blank" rel="noopener noreferrer" aria-label="打开' + esc(link.label) +
    '" title="' + esc(link.label) + '"><svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M11 3h6v6M17 3l-8 8"/><path d="M15 11v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg></a>';
}

function pointCardData(record, defaults) {
  const point = pointDetails(record, defaults);
  const useCatalogueTitle = defaults && (point.name === defaults.payload.name || !record?.payload.catalogueKey);
  return { record, defaults, point, coverTitle: useCatalogueTitle ? defaults.coverTitle : point.name,
    sortName: useCatalogueTitle ? defaults.sortName : point.name };
}

function renderPointCard({ record, defaults, point, coverTitle }) {
  const key = defaults ? 'catalogue:' + point.catalogueKey : 'record:' + record.id;
  const customPhoto = pointPhotoUrl(point.coverPhoto);
  const photo = customPhoto ? undefined : pointPhotos[defaults?.payload.catalogueKey];
  const image = customPhoto || (photo ? 'point-covers/' + point.catalogueKey + '.webp' : '');
  pointsByKey.set(key, { record, defaults, point, photo });
  return '<button class="point-cover" type="button" data-view-point="' + esc(key) + '" aria-haspopup="dialog">' +
    (image ? '<img class="point-cover-photo" src="' + esc(image) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') +
    pointOwnerBadge(point.owner) + '<span class="point-cover-title">' + esc(coverTitle) + '</span>' + pointBadges(point) +
    (point.visitDecision === '已确认到访' && point.visitDate && point.visitDate !== '未确定'
      ? '<span class="point-visit-date">' + esc(point.visitDate) + '</span>' : '') +
    '<span class="point-cover-arrow" aria-hidden="true">↗</span></button>';
}

function renderPointDetails({ record, defaults, point: p, photo }) {
  $('pointDialogTitle').textContent = p.name;
  const links = parsePointResourceLinks(p.resourceLinks)
    .map(pointResourceIcon).join('');
  $('pointDialogBadges').innerHTML = '<div class="point-status-row">' + pointBadges(p) +
    '<nav class="point-resource-links" aria-label="点位官网与相关资料">' + links + '</nav></div>';
  const details = !member ? '' : record
    ? '<details data-panel="' + esc(record.id) + '"><summary>外联进展与调研材料</summary><p class="point-desc preserve">' +
      esc(p.outreach || '待补充') + '</p>' + filesFor(record) + '</details>' + editButton(record, '更新点位与外联状态')
    : '<button class="text-button" type="button" data-point-stop="' + esc(p.catalogueKey) + '">更新点位与外联状态</button>';
  const credit = photo ? '<p class="point-photo-credit">封面 · ' + esc(photo.place) + ' · <a href="' + esc(photo.source) +
    '" target="_blank" rel="noopener noreferrer">' + esc(photo.author) + '</a>' +
    (photo.licenseUrl ? ' · <a href="' + esc(photo.licenseUrl) + '" target="_blank" rel="noopener noreferrer">' +
      esc(photo.license) + '</a>' : '') + ' · 经裁切与虚化</p>' : '';
  const owner = ownerProfiles[p.owner];
  const ownerField = owner ? pointOwnerBadge(p.owner) + '<span>' + esc(owner.name) + '</span>' : '未分配';
  const visitDate = p.visitDate || '未确定';
  const contactLines = String(cleanPointContact(p.contact) || '暂无公开联系方式').split(/\r?\n/).map(line =>
    '<span>' + esc(line) + '</span>').join('');
  $('pointDialogFields').innerHTML = '<div class="point-meta point-meta-grid">' +
    '<div class="point-meta-time"><span>时间</span><b>' + esc(visitDate) + '</b></div>' +
    '<div class="point-meta-contact"><span>联系方式</span><b class="point-meta-detail">' + contactLines + '</b></div>' +
    '<div class="point-meta-location"><span>地点</span><b class="preserve">' + esc(p.location || '未确定') + '</b></div>' +
    '<div class="point-meta-owner"><span>外联负责人</span><b class="point-owner-detail">' + ownerField + '</b></div>' +
    '</div><div class="point-brief"><div class="point-brief-section"><span>点位介绍</span><p class="preserve">' +
    esc(p.description || '待补充') + '</p></div><div class="point-brief-section"><span>计划调研方向 · ' +
    esc(p.direction || '待补充') + '</span><p class="preserve">' + esc(p.research || '待补充') +
    '</p></div></div>' + details + credit;
}

function focusPointCard(key) {
  pointGrid.querySelector('[data-view-point="' + CSS.escape(key) + '"]')?.focus({ preventScroll: true });
}

function renderPoints(records = []) {
  const focusedKey = pointGrid.contains(document.activeElement) && document.activeElement.dataset.viewPoint;
  pointsByKey.clear();
  const used = new Set();
  const items = pointDefaults.map(defaults => {
    const record = records.find(item => !used.has(item.id) && pointMatches(item, defaults));
    if (record) used.add(record.id);
    return pointCardData(record, defaults);
  });
  for (const record of records) {
    if (!used.has(record.id)) items.push(pointCardData(record));
  }
  const groups = groupedPoints(items);
  const jump = $('pointJump');
  const labels = ['共 ' + items.length + ' 个点位 · 跳转分组', ...groups.map(group => group.title + ' (' + group.items.length + ')')];
  if (jump.options.length !== labels.length || labels.some((label, i) => jump.options[i]?.text !== label)) {
    jump.replaceChildren(...labels.map((label, i) => new Option(label, String(i))));
  }
  const sections = groups.map(group => {
    const cards = group.items.map(renderPointCard).join('');
    return '<section class="point-group"><h3 tabindex="-1">' + esc(group.title) + '<small>' + group.items.length + ' 个点位</small></h3>' +
      (cards ? '<div class="point-grid">' + cards + '</div>' : '<p class="section-lead">暂无点位</p>') + '</section>';
  });
  pointGrid.innerHTML = sections.join('');
  if (focusedKey) focusPointCard(focusedKey);
  if (pointDialog.open) {
    const active = pointsByKey.get(openPointKey);
    if (active) renderPointDetails(active);
    else pointDialog.close();
  }
}

function render() {
  const expanded = new Set([...document.querySelectorAll('details[data-panel][open]')].map(el => el.dataset.panel));
  const ofKind = kind => workspace.records.filter(record => record.kind === kind);
  renderSchedule(ofKind('route'));
  renderPoints(ofKind('point'));
  $('teamRows').innerHTML = ofKind('task').sort((a, b) => a.payload.order - b.payload.order).map(record => {
    const p = record.payload;
    const advisor = p.group === '支队统筹' && Number(p.order) === 1;
    const name = advisor ? $('teamAdvisor').dataset.name : p.name;
    const role = advisor ? '指导老师 · ' + $('teamAdvisor').dataset.gender : p.role;
    return '<tr><td>' + esc(name) + '</td><td>' + esc(role) + '<br>' + esc(p.group) + '</td><td class="preserve">' + esc(p.task || '待分配') +
      '<br>' + editButton(record, '更新任务') + '</td><td><details data-panel="' + esc(record.id) + '"><summary>' + esc(p.status || '未开始') +
      '</summary><label>任务进度<select aria-label="' + esc(name) + '的任务进度" data-progress="' + esc(record.id) + '">' +
      choices(progress, p.status) + '</select></label></details></td><td>' + filesFor(record) + '</td></tr>';
  }).join('');
  $('outputGrid').innerHTML = outputs.map(({ category, number, title, description }) => {
    const cards = ofKind('output').filter(record => record.payload.category === category).map(record => {
      const p = record.payload;
      const info = forms.output.filter(f => f.key !== 'name' && p[f.key]).map(f =>
        '<dt>' + esc(f.label) + '</dt><dd>' + esc(p[f.key]) + '</dd>').join('');
      return '<div class="output-record"><h4>' + esc(p.name) + '</h4><dl>' + info + '</dl>' + editButton(record) + filesFor(record) + '</div>';
    }).join('');
    return '<article class="output-card"><div class="output-index">' + esc(number) + '</div><div><h3>' + esc(title) +
      '</h3><p class="output-desc">' + esc(description) + '</p>' + (cards || '<p class="output-desc">暂无成果记录。</p>') +
      '<button class="button ghost chapter-action" data-add="output" data-category="' + esc(category) + '" type="button">新增成果</button></div></article>';
  }).join('');
  renderMessages();
  document.querySelectorAll('details[data-panel]').forEach(el => { el.open = expanded.has(el.dataset.panel); });
}

function renderMessages() {
  const messages = workspace.messages;
  const ids = new Set(messages.map(m => m.id));
  const displayName = message => message.signed_name || message.handbook_members?.display_name || '队员';
  const renderMessage = (message, isReply = false) =>
    '<article class="message' + (isReply ? ' reply' : '') + '"><div class="message-head"><b>' +
    esc(displayName(message)) + '</b><span>' + esc(readableTime(message.created_at)) +
    '</span></div><p>' + esc(message.content) + '</p>' +
    (isReply ? '' : '<button class="text-button" type="button" data-reply="' + esc(message.id) + '">回复</button>') + '</article>';
  $('messages').innerHTML = messages.filter(m => !ids.has(m.parent_id)).map(message =>
    renderMessage(message) + messages.filter(reply => reply.parent_id === message.id).reverse().map(m => renderMessage(m, true)).join('')
  ).join('') || '<div class="empty-message">暂无留言。</div>';
}

function sync({ automatic = false, again = false } = {}) {
  if (!member) return Promise.resolve();
  if (refresh) return again ? refresh.then(() => sync()) : refresh;
  const current = member;
  refresh = api.load().then(data => {
    if (member !== current) return;
    workspace = data;
    // Keep active forms, point details and file controls in place during background sync.
    if (!automatic || (!dialog.open && !pointDialog.open && !document.activeElement?.matches('[data-upload], [data-progress]'))) render();
    status.textContent = current.display_name + ' · 已连接 · ' + readableTime(Date.now());
  }).catch(error => {
    if (member !== current) return;
    if (!api.hasSession() || error.code === '42501' || error.status === 403) {
      clearWorkspace();
      $('workspaceBar').hidden = false;
      status.textContent = '访问已失效，请重新输入访问码。';
    } else {
      status.textContent = current.display_name + ' · 同步失败，可手动刷新重试。';
    }
    if (!automatic) toast(error.message);
  }).finally(() => { refresh = null; });
  return refresh;
}

function clearWorkspace() {
  member = null;
  workspace = blank();
  if (pointDialog.open) pointDialog.close();
  render();
  visibility();
  if (dialog.open) dialog.close();
  resetReply();
  $('boardForm').reset();
}

async function connect() {
  const profile = await api.profile();
  if (!profile) {
    throw new Error('访问已失效，请重新输入访问码。');
  }
  member = profile;
  visibility();
  await sync();
}

function choices(options, selected) {
  return options.map(value => '<option' + (value === selected ? ' selected' : '') + '>' + esc(value) + '</option>').join('');
}

function renderField(f, value, required = false) {
  const input = f.type === 'textarea' ? '<textarea name="' + f.key + '" rows="3" maxlength="5000">' + esc(value) + '</textarea>'
    : f.type === 'select' ? '<select name="' + f.key + '">' + choices(f.options, value) + '</select>'
    : '<input name="' + f.key + '" type="' + f.type + '"' +
       (f.type === 'checkbox' ? (value ? ' checked' : '') : ' maxlength="500" value="' + esc(value) + '"') +
       (required ? ' required' : '') +
       (f.type === 'password' ? ' autocomplete="current-password" autocapitalize="none" spellcheck="false"' : '') + '>';
  return '<label' + (f.type === 'checkbox' ? ' class="checkbox-field">' + input + esc(f.label) : '>' + esc(f.label) + input) + '</label>';
}

function openEditor(kind, record, category, defaults) {
  const values = kind === 'route' ? routeDetails(record?.payload ?? defaults ?? {})
    : kind === 'point' ? pointDetails(record, defaults) : record?.payload;
  if (kind === 'point') {
    const visit = String(values.visitDate || '未确定').match(/^(\d{1,2}\.\d{1,2})\s*(上午|下午|晚上|全天)?$/);
    if (visit && visitDateOptions.includes(visit[1])) {
      values.visitDate = visit[1];
      values.visitPeriod = visit[2] || '未确定';
      values.visitDateCustom = '';
    } else if (values.visitDate === '未确定') {
      values.visitPeriod = '未确定';
      values.visitDateCustom = '';
    } else {
      values.visitDateCustom = values.visitDate;
      values.visitDate = '其他日期';
      values.visitPeriod = '未确定';
    }
  }
  edit = { kind, record, category, values };
  const signingIn = kind === 'login';
  $('dialogTitle').textContent = signingIn ? '输入访问码'
    : (record ? '更新' : '新增') + names[kind];
  $('dialogSubmit').textContent = signingIn ? '进入协作' : '保存';
  const fields = signingIn ? [field('code', '支队访问码', 'password')] : forms[kind];
  $('dialogFields').innerHTML = fields.map(f => renderField(f,
    f.key === 'owner' ? ownerProfiles[values?.owner]?.name ?? values?.owner : values?.[f.key], signingIn || f.key === 'name' ||
    (kind === 'route' && f.key === 'location'))).join('');
  if (kind === 'point') syncCustomVisitDateField();
  $('dialogError').textContent = '';
  dialog.showModal();
}

function syncCustomVisitDateField() {
  const date = $('dialogFields').querySelector('[name="visitDate"]');
  const custom = $('dialogFields').querySelector('[name="visitDateCustom"]');
  if (!date || !custom) return;
  const label = custom.closest('label');
  const useCustomDate = date.value === '其他日期';
  label.hidden = !useCustomDate;
  custom.required = useCustomDate;
}

$('dialogFields').addEventListener('change', event => {
  if (event.target.matches('[name="visitDate"]')) syncCustomVisitDateField();
});

function resetReply() {
  replyTo = null;
  $('replyHeading').hidden = true;
  $('cancelReply').hidden = true;
}

async function run(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

$('workspaceForm').addEventListener('submit', async event => {
  event.preventDefault();
  const active = edit;
  const data = new FormData(event.currentTarget);
  const button = $('dialogSubmit');
  button.disabled = true;
  $('cancelDialog').disabled = true;
  $('closeDialog').disabled = true;
  $('dialogError').textContent = '';
  try {
    const { kind, record, category } = active;
    if (kind === 'login') {
      await api.unlock(data.get('code'));
      await connect();
    } else {
      const payload = { ...active.values };
      if (category) payload.category = category;
      for (const f of forms[kind]) payload[f.key] = f.type === 'checkbox' ? data.has(f.key) : data.get(f.key).trim();
      if (kind === 'point') {
        if (!pointRegionGroups.some(group => group.title === payload.pointRegion)) throw new Error('请选择点位所属地区。');
        payload.pointDetailsVersion = 2;
        payload.owner = ownerKeyFromName(payload.owner);
        if (payload.visitDate === '其他日期') {
          payload.visitDate = payload.visitDateCustom || '未确定';
        } else if (payload.visitDate !== '未确定' && payload.visitPeriod !== '未确定') {
          payload.visitDate += ' ' + payload.visitPeriod;
        } else if (payload.visitDate !== '未确定' && payload.visitPeriod === '全天') {
          payload.visitDate += ' 全天';
        }
        delete payload.visitPeriod;
        delete payload.visitDateCustom;
        payload.confirmed = payload.visitDecision === '已确认到访';
      }
      if ((kind === 'point' || kind === 'output') && !payload.name) throw new Error('请填写名称。');
      if (kind === 'point' && payload.coverPhoto && !pointPhotoUrl(payload.coverPhoto)) throw new Error('封面照片地址须以 HTTPS 开头。');
      if (kind === 'point' && payload.resourceLinks.split(/\r?\n/).some(line => line.trim() &&
        !parsePointResourceLinks(line.trim()).length)) throw new Error('链接请按“名称 | HTTPS 链接”填写，每行一条。');
      if (kind === 'route' && !payload.location) throw new Error('请填写城市或地区。');
      await api.saveRecord(kind, payload, record);
      toast('已保存到队内协作空间。');
      await sync({ again: true });
    }
    dialog.close();
  } catch (error) {
    $('dialogError').textContent = error.message;
    visibility();
  } finally {
    button.disabled = false;
    $('cancelDialog').disabled = false;
    $('closeDialog').disabled = false;
  }
});

for (const id of ['closeDialog', 'cancelDialog']) $(id).addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if ($('dialogSubmit').disabled) event.preventDefault(); });
dialog.addEventListener('close', () => {
  $('dialogFields').replaceChildren();
  if (pointDialog.open && !pointDialog.contains(document.activeElement)) $('closePointDialog').focus();
});
$('closePointDialog').addEventListener('click', () => pointDialog.close());
pointDialog.addEventListener('close', () => {
  if (pointDialog.open) return;
  $('pointDialogFields').replaceChildren();
  const notification = $('toast');
  if (pointDialog.contains(notification)) {
    notification.classList.remove('show');
    document.body.append(notification);
  }
  if (openPointKey && !document.activeElement?.matches('[data-view-point]')) focusPointCard(openPointKey);
  openPointKey = undefined;
});
pointGrid.addEventListener('error', event => {
  if (event.target.matches('.point-cover-photo')) event.target.hidden = true;
}, true);
$('loginButton').addEventListener('click', () => openEditor('login'));
$('refreshButton').addEventListener('click', () => sync());
$('logoutButton').addEventListener('click', event => run(event.currentTarget, async () => {
  try { await api.signOut(); } finally { clearWorkspace(); }
}));
$('cancelReply').addEventListener('click', resetReply);

document.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.viewPoint) {
    const point = pointsByKey.get(target.dataset.viewPoint);
    if (!point) return;
    openPointKey = target.dataset.viewPoint;
    renderPointDetails(point);
    pointDialog.showModal();
    pointDialog.scrollTop = 0;
    return;
  }
  if (!member) return;
  const { add, edit: id, file, reply } = target.dataset;
  if (add) openEditor(add, undefined, target.dataset.category);
  if (target.dataset.routeStop) {
    openEditor('route', undefined, undefined, routeStops.find(stop => stop.location === target.dataset.routeStop));
  }
  if (target.dataset.pointStop) {
    openEditor('point', undefined, undefined, pointDefaults.find(point => point.payload.catalogueKey === target.dataset.pointStop));
  }
  if (id) {
    const record = workspace.records.find(r => r.id === id);
    if (record) openEditor(record.kind, record, undefined, record.kind === 'point'
      ? pointDefaults.find(point => pointMatches(record, point)) : undefined);
  }
  if (file) run(target, async () => {
    const attachment = workspace.files.find(f => f.id === file);
    if (!attachment) return;
    const bytes = await api.download(attachment.object_path);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  if (reply) {
    const message = workspace.messages.find(m => m.id === reply);
    if (!message) return;
    replyTo = reply;
    $('replyHeading').textContent = '回复 ' + (message.signed_name || message.handbook_members?.display_name || '队员');
    $('replyHeading').hidden = false;
    $('cancelReply').hidden = false;
    $('boardForm').elements.content.focus();
  }
});

document.addEventListener('change', event => {
  const control = event.target;
  if (!member) return;
  if (control.dataset.progress) run(control, async () => {
    const record = workspace.records.find(r => r.id === control.dataset.progress);
    if (!record) return;
    try {
      await api.saveRecord('task', { ...record.payload, status: control.value }, record);
      toast('已更新任务进度。');
    } finally {
      await sync({ again: true });
    }
  });
  if (control.dataset.upload && control.files.length) run(control, async () => {
    const files = [...control.files];
    const failures = [];
    for (const file of files) {
      if (file.size === 0 || file.size > 20 * 1024 * 1024) {
        failures.push(file.name + '（大小需在 0–20 MB 之间）');
        continue;
      }
      try { await api.upload(control.dataset.upload, file); }
      catch { failures.push(file.name); }
    }
    control.value = '';
    await sync({ again: true });
    toast(failures.length ? '未上传：' + failures.join('、') : '附件已上传，全队可下载。');
  });
});

$('boardForm').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const content = form.elements.content.value.trim();
  if (!member || !content) return;
  const parent = replyTo;
  run(form.querySelector('button[type=submit]'), async () => {
    const signature = form.elements.signature.value.trim();
    await api.addMessage(content, parent, signature);
    form.elements.content.value = '';
    resetReply();
    toast('留言已发布。');
    await sync({ again: true });
  });
});

$('pointJump').addEventListener('change', event => {
  const heading = pointGrid.querySelectorAll('.point-group > h3')[event.target.selectedIndex - 1];
  event.target.selectedIndex = 0;
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start' });
});

renderPoints();
$('pointSort').addEventListener('click', event => {
  const button = event.target.closest('[data-point-sort]');
  if (!button || button.dataset.pointSort === pointSortMode) return;
  pointSortMode = button.dataset.pointSort;
  for (const option of $('pointSort').querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option === button));
  }
  renderPoints(member ? workspace.records.filter(record => record.kind === 'point') : []);
  if ($('points').getBoundingClientRect().top < 0) $('points').scrollIntoView();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pointGrid.animate([{ opacity: .65, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 270, easing: 'ease-out' });
  }
});
visibility();
if (api?.hasSession()) connect().catch(error => { visibility(); $('workspaceBar').hidden = false; status.textContent = error.message; });
setInterval(() => { if (!document.hidden) sync({ automatic: true }); }, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync({ automatic: true }); });


// Keep the view local. A change of photo never changes the team's records.
const plates = [...document.querySelectorAll('.plate')];
let plateIndex = 0;
function showPlate(step) {
  plates[plateIndex].inert = true;
  plateIndex = (plateIndex + step + plates.length) % plates.length;
  const plate = plates[plateIndex];
  plate.inert = false;
  $('plateNumber').textContent = plateIndex + 1;
  $('platePlace').textContent = plate.querySelector('button').textContent;
}
document.querySelectorAll('[data-step]').forEach(button => {
  button.addEventListener('click', () => showPlate(Number(button.dataset.step)));
});
$('overview').addEventListener('keydown', event => {
  if (event.target.matches('[data-step]') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    showPlate(event.key === 'ArrowRight' ? 1 : -1);
  }
});

const header = document.querySelector('.topbar');
const readingLine = header.querySelector('.read-progress');
const menu = header.querySelector('.main-nav');
const chapters = [...menu.children].map(link => ({ link, section: $(link.hash.slice(1)) }));
let activeLink;
let pendingFrame = false;
function updateReadingPosition() {
  pendingFrame = false;
  const height = header.offsetHeight;
  const range = document.documentElement.scrollHeight - innerHeight;
  const progress = Math.max(0, Math.min(1, scrollY / Math.max(1, range)));
  const visible = chapters.filter(item => !item.section.hidden);
  const current = progress >= .999 ? visible.at(-1)
    : visible.filter(item => item.section.getBoundingClientRect().top <= height + 45).at(-1) || visible[0];
  readingLine.style.transform = 'scaleX(' + progress + ')';
  if (current.link === activeLink) return;
  activeLink?.removeAttribute('aria-current');
  activeLink = current.link;
  activeLink.setAttribute('aria-current', 'location');
  const bounds = activeLink.getBoundingClientRect();
  const frame = menu.getBoundingClientRect();
  if (bounds.left < frame.left || bounds.right > frame.right) {
    menu.scrollLeft += (bounds.left + bounds.right - frame.left - frame.right) / 2;
  }
}
function queueReadingPosition() {
  if (pendingFrame) return;
  pendingFrame = true;
  requestAnimationFrame(updateReadingPosition);
}
window.addEventListener('scroll', queueReadingPosition, { passive: true });
const layoutObserver = new ResizeObserver(() => {
  document.documentElement.style.setProperty('--header', header.offsetHeight + 'px');
  queueReadingPosition();
});
layoutObserver.observe(header);
layoutObserver.observe(document.body);
queueReadingPosition();
