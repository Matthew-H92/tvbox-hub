// 夸克盘搜 · FongMi 5.9.9 模块蜘蛛（QuickJS）
// 搜索源：yunso 开放搜索 API（返回多网盘原始链接，只保留夸克）
// 播放：夸克分享 → 目录 → 转存 → 直链（需在站点 ext 里填 quark_cookie）
import {Spider, net, local, dialog, openWeb} from "catvod";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const API = "https://www.yunso.net/api/opensearch.php";
const REF = "https://movie.douban.com/";
const FALLBACK_PIC = "https://gh-proxy.org/https://raw.githubusercontent.com/Matthew-H92/tvbox-hub/main/wall/qk_poster.jpg";
const VIDEO_EXT = /\.(mp4|mkv|avi|mov|flv|wmv|ts|m2ts|webm|rmvb|mpg|m4v|3gp)(\?|$)/i;

// 首页分类 = 常搜的儿童/动画关键词
const LOGIN_TID = "__login";
const HOT = [
  { tid: "小猪佩奇", name: "🐷 小猪佩奇" },
  { tid: "汪汪队", name: "🐶 汪汪队" },
  { tid: "超级飞侠", name: "✈️ 超级飞侠" },
  { tid: "海底小纵队", name: "🐙 海底小纵队" },
  { tid: "奥特曼", name: "🦸 奥特曼" },
  { tid: "超级宝贝JOJO", name: "👶 超级宝贝JOJO" },
  { tid: "宝宝巴士", name: "🚌 宝宝巴士" },
  { tid: "贝乐虎", name: "🐯 贝乐虎" },
  { tid: "儿歌多多", name: "🎵 儿歌多多" },
  { tid: "少儿英语动画", name: "🔤 少儿英语动画" }
];

function isVideo(name) {
  const s = String(name || "");
  if (!s) return false;
  if (/\.(txt|pdf|docx?|xlsx?|pptx?|zip|rar|7z|jpg|jpeg|png|gif|nsp|xci|iso|exe|apk|nfo|srt|ass)$/i.test(s)) return false;
  return VIDEO_EXT.test(s);
}

// 封面：用豆瓣 suggest 找同名海报；找不到用仓库里的默认海报
function pic(u) {
  const s = String(u || "");
  if (!s) return FALLBACK_PIC;
  if (!/doubanio\.com/i.test(s)) return s;
  return s.indexOf("@Referer=") >= 0 ? s : s + "@Referer=" + REF;
}

function uuid() {
  const h = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 32; i++) s += h[Math.floor(Math.random() * 16)];
  return s.slice(0, 8) + "-" + s.slice(8, 12) + "-4" + s.slice(13, 16) + "-a" + s.slice(17, 20) + "-" + s.slice(20, 32);
}

function cleanTitle(name) {
  let s = String(name || "");
  s = s.replace(/\.(mp4|mkv|avi|mov|flv|wmv|ts|m2ts|webm|rmvb|mpg|m4v|3gp)(\?.*)?$/i, "");
  s = s.replace(/[\[\(（【《\]\)）】》]/g, " ");
  s = s.replace(/[\._\-]+/g, " ");
  s = s.replace(/(4K|8K|1080P|720P|2160P|HDR|HEVC|H265|H264|MP4|MKV|国语|粤语|国粤双语|中字|中英双字|中英字幕|双语|完整版|全集|全季|合集|最新|更新至\d+集?|第[一二三四五六七八九十\d]+季|\d+-\d+季|\d+集全?|\d+话)/gi, " ");
  s = s.replace(/[|｜·／\\/]+/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function titleCandidates(name) {
  const c = cleanTitle(name);
  const out = [];
  const push = (x) => { x = String(x || "").trim(); if (x && x.length >= 2 && out.indexOf(x) < 0) out.push(x); };
  push(c);
  const head = c.split(" ")[0];
  push(head);
  const cjk = head.match(/^[\u4e00-\u9fa5·：:]+/);
  if (cjk) push(cjk[0].slice(0, 12));
  const lat = c.match(/^[A-Za-z0-9 :'&!-]{3,}/);
  if (lat) push(lat[0].trim());
  return out.slice(0, 3);
}

export default class QuarkPan extends Spider {
  constructor() {
    super();
    this.quarkCookie = "";
    this.picCache = {};
    try {
      const v = local.get("quark_cookie", "");
      if (v) this.quarkCookie = String(v).trim();
    } catch (e) {}
  }

  init(ext) {
    try {
      const v = local.get("quark_cookie", "");
      if (v) this.quarkCookie = String(v).trim();
    } catch (e) {}
    if (!ext) return;
    try {
      const o = typeof ext === "string" ? JSON.parse(ext) : ext;
      const c = (o && o.cookies) || o || {};
      const v = c.quark_cookie || c.quark || c.cookie || "";
      if (v) this.quarkCookie = String(v).trim();
    } catch (e) {
      // 非 JSON ext，忽略
    }
  }

  // ---------- 搜索 ----------
  async yunso(kw) {
    const url = API + "?wd=" + encodeURIComponent(kw) + "&mode=90001&limit=20";
    let r = null;
    for (let i = 0; i < 3; i++) {
      r = await net.req(url, { headers: { "User-Agent": UA, "Accept": "application/json,text/plain,*/*", "Referer": "https://www.yunso.net/" }, timeout: 9000 });
      if (!r.error && r.code === 200) break;
      await net.sleep(400);
    }
    if (!r || r.error) throw new Error("盘搜失败：" + ((r && r.error) || ""));
    if (r.code !== 200) throw new Error("盘搜失败 HTTP " + r.code);
    let j;
    try { j = JSON.parse(r.content || "{}"); } catch (e) { throw new Error("盘搜返回异常"); }
    const data = Array.isArray(j.Data) ? j.Data : [];
    const out = [];
    for (const it of data) {
      const link = String(it && it.Scrurl || "");
      const m = link.match(/pan\.quark\.cn\/s\/([0-9a-zA-Z]+)/);
      if (!m) continue;
      const pm = link.match(/[?&]pwd=([0-9a-zA-Z]+)/);
      out.push({
        shareId: m[1],
        passcode: String(it.Scrpass || (pm ? pm[1] : "") || "").trim(),
        name: String(it.ScrName || "夸克分享").trim(),
        time: Number(it.addtime || 0)
      });
    }
    return out;
  }

  async coverOf(name) {
    const cands = titleCandidates(name);
    if (!cands.length) return FALLBACK_PIC;
    const key = cands[0].slice(0, 24);
    if (this.picCache[key] !== undefined) return this.picCache[key];
    let res = "";
    for (const q of cands) {
      // 1) 豆瓣全站联想（带 cover_url）
      try {
        const url = "https://www.douban.com/j/search_suggest?q=" + encodeURIComponent(q);
        const r = await net.req(url, { headers: { "User-Agent": UA, "Referer": "https://www.douban.com/" }, timeout: 7000 });
        if (!r.error && r.code === 200) {
          const j = JSON.parse(r.content || "{}");
          const cards = (j && j.cards) || [];
          const c = cards.find(x => x && (x.cover_url || x.img) && x.type !== "group");
          if (c) { res = pic(c.cover_url || c.img); break; }
        }
      } catch (e) {}
      // 2) 老接口兜底
      try {
        const url = "https://movie.douban.com/j/subject_suggest?q=" + encodeURIComponent(q) + "&callback=x";
        const r = await net.req(url, { headers: { "User-Agent": UA, "Referer": "https://movie.douban.com/" }, timeout: 7000 });
        if (!r.error && r.code === 200) {
          const t = String(r.content || "").replace(/^[^\[]*/, "").replace(/[^\]]*$/, "");
          const arr = JSON.parse(t || "[]");
          if (Array.isArray(arr) && arr.length && arr[0].img) { res = pic(arr[0].img); break; }
        }
      } catch (e) {}
    }
    if (!res) res = FALLBACK_PIC;
    this.picCache[key] = res;
    return res;
  }

  async searchResult(key, period) {
    const list = await this.yunso(key);
    const items = await Promise.all(list.map(async it => {
      const id = "qk|" + it.shareId + "|" + it.passcode + "|" + encodeURIComponent(it.name);
      const cover = await this.coverOf(it.name);
      const date = it.time ? new Date(it.time).toISOString().slice(0, 10) : "";
      return {
        vod_id: id,
        vod_name: it.name,
        vod_pic: cover,
        vod_remarks: "夸克网盘" + (date ? " · " + date : "")
      };
    }));
    return items.slice(0, period || 30);
  }

  async homeContent(filter) {
    const cls = [{ type_id: LOGIN_TID, type_name: "🔑 扫码登录夸克" }].concat(HOT.map(x => ({ type_id: x.tid, type_name: x.name })));
    return { class: cls, list: [] };
  }

  async homeVideoContent() {
    try {
      return { list: await this.searchResult("小猪佩奇", 10) };
    } catch (e) {
      return { list: [] };
    }
  }

  async categoryContent(tid, pg, filter, extend) {
    if (tid === LOGIN_TID) {
      const logged = !!this.quarkCookie;
      const items = [{
        vod_id: "qklogin",
        vod_name: logged ? "✅ 夸克已登录 · 点我重新扫码" : "扫码登录夸克网盘",
        vod_pic: FALLBACK_PIC,
        vod_remarks: logged ? "已保存凭证" : "点我打开二维码"
      }];
      return { list: items, page: 1, pagecount: 1, limit: 30, total: 1 };
    }
    const items = await this.searchResult(tid, 30);
    return { list: items, page: 1, pagecount: 1, limit: 30, total: items.length };
  }

  async searchContent(key, quick, pg) {
    const items = await this.searchResult(key, 30);
    return { list: items };
  }

  // ---------- 夸克接口 ----------
  qHeaders(withCookie) {
    const h = { "User-Agent": UA, "Referer": "https://pan.quark.cn/" };
    if (withCookie && this.quarkCookie) h["Cookie"] = this.quarkCookie;
    return h;
  }

  async qJson(url, opts) {
    const r = await net.req(url, opts);
    if (r.error) throw new Error(r.error);
    try { return JSON.parse(r.content || "{}"); } catch (e) { return {}; }
  }

  async quarkToken(shareId, passcode) {
    const j = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=", {
      method: "POST", headers: this.qHeaders(false), data: { pwd_id: shareId, passcode: passcode || "" }
    });
    const st = j && j.data && j.data.stoken;
    if (st) return String(st);
    const msg = (j && (j.message || j.msg)) || "";
    if (/passcode|提取码|密码/i.test(msg)) throw new Error("夸克提取码错误或需要提取码");
    throw new Error("夸克分享不存在或已失效");
  }

  async quarkCatalog(shareId, passcode) {
    const stoken = await this.quarkToken(shareId, passcode);
    const st = stoken;
    const list = [], seen = {};
    const queue = ["0"];
    let guard = 0;
    while (queue.length && guard++ < 30) {
      const pdir = queue.shift();
      for (let page = 1; page <= 6; page++) {
        const q = [
          "pr=ucpro", "fr=pc", "uc_param_str=", "ver=2",
          "pwd_id=" + encodeURIComponent(shareId), "stoken=" + encodeURIComponent(st),
          "pdir_fid=" + encodeURIComponent(pdir), "force=0", "_page=" + page, "_size=200",
          "_fetch_total=1", "_sort=" + encodeURIComponent("file_type:asc,file_name:asc")
        ].join("&");
        const j = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?" + q, { headers: this.qHeaders(false) });
        const arr = (j && j.data && j.data.list) || [];
        for (const it of arr) {
          if (it.dir) { queue.push(it.fid); continue; }
          if (seen[String(it.fid)]) continue;
          if (!isVideo(it.file_name)) continue;
          seen[String(it.fid)] = true;
          list.push({
            fid: it.fid, name: it.file_name, size: it.size,
            ft: it.share_fid_token || "",
            pdir: it.pdir_fid == null ? pdir : it.pdir_fid
          });
        }
        if (arr.length < 200) break;
      }
    }
    list.sort((a, b) => String(a.name).localeCompare(String(b.name), "zh"));
    return { list, shareId, passcode, stoken: st };
  }

  decode(id) {
    const p = String(id || "").split("|");
    if (p[0] === "qk") {
      return { shareId: p[1] || "", passcode: p[2] || "", name: decodeURIComponent(p[3] || "") };
    }
    // 播放直链：qkp|shareId|pwd|fid|ft|pdir|stoken
    if (p[0] === "qkp") {
      return { type: "play", fid: p[3], ft: p[4], pdir: p[5], stoken: p[6], sid: p[1], pwd: p[2] };
    }
    throw new Error("参数错误");
  }

  // ---------- 夸克扫码登录（应用内弹二维码，手机夸克 App 扫） ----------
  async qrStart() {
    const rid = uuid();
    const url = "https://uop.quark.cn/cas/ajax/getTokenForQrcodeLogin?client_id=532&request_id=" + rid + "&v=1.2";
    const r = await net.req(url, { headers: { "User-Agent": UA, "Referer": "https://pan.quark.cn/" }, timeout: 8000 });
    if (r.error) throw new Error("获取二维码失败：" + r.error);
    let j = {};
    try { j = JSON.parse(r.content || "{}"); } catch (e) {}
    const token = j && j.data && j.data.members && j.data.members.token;
    if (!token) throw new Error("获取二维码失败");
    const page = "https://su.quark.cn/4_eMHBJ?token=" + encodeURIComponent(token) + "&client_id=532&ssb=weblogin&uc_param_str=&uc_biz_str="
      + encodeURIComponent("S:custom|OPT:SAREA@0|OPT:IMMERSIVE@1|OPT:BACK_BTN_STYLE@0");
    return { rid: rid, token: token, page: page };
  }

  async qrExchange(ticket) {
    const enc = encodeURIComponent(ticket);
    // 1) 账号页落 cookie（cookie:true → 走 WebView CookieManager 存取）
    await net.req("https://pan.quark.cn/account/info?st=" + enc + "&lw=scan", {
      headers: { "User-Agent": UA, "Referer": "https://pan.quark.cn/" }, cookie: true, timeout: 10000
    });
    // 2) 手机端 serviceTicket（部分接口需要，顺手取）
    try {
      await net.req("https://pan.quark.cn/account/mobileinfo?pr=ucpro&fr=h5&st=" + enc, {
        headers: { "User-Agent": UA, "Referer": "https://pan.quark.cn/" }, cookie: true, timeout: 8000
      });
    } catch (e) {}
    let cookie = "";
    try { cookie = String(net.getCookie("https://pan.quark.cn/") || ""); } catch (e) {}
    if (!/__pus=/.test(cookie)) return "";
    this.quarkCookie = cookie;
    try { local.set("quark_cookie", cookie); } catch (e) {}
    return cookie;
  }

  async qrPoll(st) {
    const url = "https://uop.quark.cn/cas/ajax/getServiceTicketByQrcodeToken?client_id=532&request_id=" + st.rid
      + "&token=" + encodeURIComponent(st.token) + "&v=1.2";
    const r = await net.req(url, { headers: { "User-Agent": UA, "Referer": "https://pan.quark.cn/" }, timeout: 8000 });
    if (r.error) return { state: "waiting" };
    let j = {};
    try { j = JSON.parse(r.content || "{}"); } catch (e) {}
    const status = Number(j && j.status);
    if (status === 2000000) {
      const ticket = j.data && j.data.members && j.data.members.service_ticket;
      if (!ticket) return { state: "expired" };
      const cookie = await this.qrExchange(ticket);
      return cookie ? { state: "ok", cookie: cookie } : { state: "failed" };
    }
    if (status === 50004001) return { state: "waiting" };
    return { state: "expired" };
  }

  async loginByQr() {
    const state = { ok: false, cookie: "", st: await this.qrStart() };
    await dialog({
      title: "扫码登录夸克网盘",
      message: "用手机【夸克 App】扫一扫下面的二维码 → 在手机上点「确认登录」→ 再按遥控器的「我已确认」。",
      qrcode: state.st.page,
      cancelable: true,
      buttons: [
        { id: "poll", label: "我已确认" },
        { id: "refresh", label: "换一张码" },
        { id: "close", label: "关闭" }
      ]
    }, async (ev) => {
      const button = ev && ev.button;
      if (button === "refresh") {
        state.st = await this.qrStart();
        return { qrcode: state.st.page, message: "二维码已刷新，请重新扫码" };
      }
      if (button === "poll") {
        let last = { state: "waiting" };
        for (let i = 0; i < 3; i++) {
          last = await this.qrPoll(state.st);
          if (last.state !== "waiting") break;
          if (i < 2) await net.sleep(800);
        }
        if (last.state === "ok") {
          state.ok = true;
          state.cookie = last.cookie;
          return { message: "✅ 登录成功，已保存夸克凭证", close: true };
        }
        if (last.state === "expired") return { message: "二维码已过期，请按「换一张码」" };
        if (last.state === "failed") return { message: "已扫码但没拿到登录态，请按「换一张码」重试" };
        return { message: "还没收到确认：先在手机上点「确认登录」，再按一次「我已确认」" };
      }
      return null;
    });
    return state.ok ? state.cookie : "";
  }

  jarCookie() {
    try {
      const c = String(net.getCookie("https://pan.quark.cn/") || "");
      return /__pus=/.test(c) ? c : "";
    } catch (e) {
      return "";
    }
  }

  async loginDetail() {
    const had = !!this.quarkCookie;
    let msg = "";
    // 若之前在网页视图里扫码登录过，CookieManager 里已有凭证，直接采纳
    const jar = this.jarCookie();
    if (jar && jar !== this.quarkCookie) {
      this.quarkCookie = jar;
      try { local.set("quark_cookie", jar); } catch (e) {}
    }
    if (!this.quarkCookie) {
      try {
        await this.loginByQr();
      } catch (e) {
        // 弹窗不可用时退回：打开夸克网页登录页，手机扫一扫后自动返回
        let opened = false;
        try {
          opened = openWeb({
            url: "https://pan.quark.cn/",
            mode: "browser",
            cookie: [{ url: "https://pan.quark.cn/", keys: ["__pus"] }]
          });
        } catch (e2) {}
        msg = opened
          ? "已打开夸克网页登录页：用手机夸克 App 扫一扫登录，登录后会自动返回；返回后再点一次本卡片即可完成绑定。"
          : "登录弹窗不可用：" + (e && e.message ? e.message : e);
      }
    }
    const ok = !!this.quarkCookie;
    const keys = ok ? this.quarkCookie.split(";").map(x => x.split("=")[0].trim()).filter(Boolean) : [];
    const line = ok ? "✅ 夸克已登录，凭证已保存在电视本地，重启不丢。" : (had ? "仍保留之前的凭证。" : "尚未登录。");
    return {
      list: [{
        vod_id: "qklogin",
        vod_name: ok ? "✅ 夸克已登录" : "未登录夸克",
        vod_pic: FALLBACK_PIC,
        vod_remarks: ok ? "已保存凭证" : "点我重新扫码",
        vod_content: line + (msg ? "\n" + msg : "") + (ok ? "\nCookie 项：" + keys.join("、") : "")
      }]
    };
  }

  async detailContent(ids) {
    const id = Array.isArray(ids) ? ids[0] : ids;
    if (id === "qklogin") return this.loginDetail();
    const it = this.decode(id);
    const cat = await this.quarkCatalog(it.shareId, it.passcode);
    if (!cat.list.length) throw new Error("该分享里没有视频文件");
    const cover = await this.coverOf(it.name);
    const eps = cat.list.map(f => String(f.name).replace(/\$/g, "＄").replace(/#/g, "＃") + "$qkp|" + it.shareId + "|" + it.passcode + "|" + f.fid + "|" + f.ft + "|" + f.pdir + "|" + cat.stoken);
    return {
      list: [{
        vod_id: id,
        vod_name: it.name,
        vod_pic: cover,
        vod_remarks: "夸克网盘 · " + cat.list.length + " 个文件",
        vod_content: "夸克网盘分享，共 " + cat.list.length + " 个视频文件。首播需转存到自己的夸克空间（需 Cookie）。",
        vod_play_from: "夸克网盘",
        vod_play_url: eps.join("#")
      }]
    };
  }

  // ---------- 转存 + 直链 ----------
  async qFolder() {
    const q = "pr=ucpro&fr=pc&uc_param_str=";
    const j = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/file/sort?" + q + "&pdir_fid=0&_page=1&_size=50&_fetch_total=1&_fetch_sub_dirs=0&_sort=file_type:asc,updated_at:desc&fetch_all_file=1&fetch_risk_file_name=1", { headers: this.qHeaders(true) });
    const list = (j && j.data && j.data.list) || [];
    const f = list.find(x => x.dir && x.file_name === "ftv-cache");
    if (f) return f.fid;
    const c = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/file?" + q, {
      method: "POST", headers: this.qHeaders(true),
      data: { pdir_fid: "0", file_name: "ftv-cache", dir_path: "", dir_init_lock: false }
    });
    if (c && c.status === 200 && c.code === 0 && c.data) return c.data.fid;
    return "0";
  }

  async qSave(ref) {
    const toFid = await this.qFolder();
    if (!toFid || toFid === "0") throw new Error("夸克缓存目录创建失败（Cookie 可能失效）");
    const q = "pr=ucpro&fr=pc&uc_param_str=";
    const st = String(ref.st || "");
    // stoken 必须原样（base64 原字符），不能把 +/ 换成 -_；域名按 drive-pc → drive-h → drive.quark 依次试
    const hosts = ["https://drive-pc.quark.cn/1/clouddrive/", "https://drive-h.quark.cn/1/clouddrive/", "https://drive.quark.cn/1/clouddrive/"];
    let j = null, base = hosts[0], errMsg = "";
    for (const h of hosts) {
      j = await this.qJson(h + "share/sharepage/save?" + q, {
        method: "POST", headers: this.qHeaders(true),
        data: { fid_list: [ref.fid], fid_token_list: [ref.ft], pdir_fid: ref.pdir || "0", pwd_id: ref.sid, scene: "link", stoken: st, to_pdir_fid: toFid }
      });
      if (j && (j.code == null || Number(j.code) === 0) && (j.status == null || Number(j.status) === 200)) { base = h; errMsg = ""; break; }
      errMsg = (j && (j.message || j.msg)) || "网络异常";
      base = h;
      if (h === hosts[hosts.length - 1]) break;
    }
    if (errMsg) throw new Error("夸克转存失败：" + errMsg);
    const pick = (o) => {
      const d = o && o.data;
      const cands = [d, d && d.task_resp && d.task_resp.data];
      for (const e of cands) {
        const s = e && e.save_as;
        const f = s && (s.save_as_top_fids || s.save_as_select_top_fids);
        if (Array.isArray(f) && f.length) return String(f[0]);
      }
      return "";
    };
    let fid = pick(j);
    if (fid) return fid;
    const taskId = j.data && j.data.task_id;
    if (!taskId) throw new Error("夸克转存任务异常");
    for (let i = 0; i < 6; i++) {
      await net.sleep(1000);
      const t = await this.qJson(base + "task?" + q + "&task_id=" + encodeURIComponent(String(taskId)) + "&retry_index=" + i, { headers: this.qHeaders(true) });
      fid = pick(t);
      if (fid) return fid;
    }
    throw new Error("夸克转存超时");
  }

  async resolveQuark(ref) {
    if (!this.quarkCookie) throw new Error("夸克未登录：请到「夸克盘搜 → 🔑 扫码登录夸克」用手机夸克 App 扫码登录");
    const myFid = await this.qSave(ref);
    const base = "https://drive-pc.quark.cn/1/clouddrive/";
    const play = await this.qJson(base + "file/v2/play?pr=ucpro&fr=pc&uc_param_str=", {
      method: "POST", headers: this.qHeaders(true),
      data: { fid: myFid, resolutions: "normal,low,high,super,2k,4k" }
    });
    const vs = (play && play.data && play.data.video_list) || [];
    let url = "";
    for (const want of ["4k", "2k", "super", "high", "normal"]) {
      const v = vs.find(x => String(x.resolution) === want && x.video_info && x.video_info.url);
      if (v) { url = v.video_info.url; break; }
    }
    if (!url) throw new Error("夸克播放地址获取失败（Cookie 过期或转存受限）");
    return { parse: 0, url, header: { "User-Agent": UA, "Cookie": this.quarkCookie, "Referer": "https://pan.quark.cn/" } };
  }

  async playerContent(flag, id, vipFlags) {
    const ref = this.decode(id);
    if (ref.type !== "play") throw new Error("播放参数错误");
    return await this.resolveQuark(ref);
  }
}
