// 全盘搜4K · FongMi 5.9.9 模块蜘蛛（QuickJS）
// 后端 PanSou (quanpan.xyz)：搜索 → 选分享 → 读目录 → 取直链。
// UC 免登可播；夸克需在站点 ext 里填 quark_cookie。
import {Spider, net} from "catvod";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const UC_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) uc-cloud-drive/2.5.20 Chrome/100.0.4896.160 Electron/18.3.5.4-b478491100 Safari/537.36 Channel/pckk_other_ch";
const SITE = "https://quanpan.xyz";
const PROVIDERS = ["uc", "quark"];
const PNAME = { uc: "UC网盘", quark: "夸克网盘" };
const VIDEO_EXT = /\.(mp4|mkv|avi|mov|flv|wmv|ts|m2ts|webm|rmvb|mpg|m4v|3gp|mp3|m4a|aac|wav|flac)(\?|$)/i;

function isVideo(name, cat) {
  return cat === "video" || cat === "audio" || VIDEO_EXT.test(String(name || ""));
}

export default class QuanPan extends Spider {
  constructor() {
    super();
    this.token = "";
    this.tokenAt = 0;
    this.quarkCookie = "";
  }

  init(ext) {
    if (!ext) return;
    try {
      const o = typeof ext === "string" ? JSON.parse(ext) : ext;
      const c = (o && o.cookies) || o || {};
      if (c.quark_cookie) this.quarkCookie = String(c.quark_cookie).trim();
      if (c.quark) this.quarkCookie = this.quarkCookie || String(c.quark).trim();
    } catch (e) {
      // 忽略非 JSON ext
    }
  }

  async key() {
    const now = Date.now();
    if (this.token && now - this.tokenAt < 600 * 1000) return this.token;
    const r = await net.json(SITE + "/api/auth/token", { headers: { "User-Agent": UA, "Referer": SITE + "/" } });
    const t = r && r.data && r.data.token;
    if (!t) throw new Error("全盘搜鉴权失败");
    this.token = t;
    this.tokenAt = now;
    return t;
  }

  async apiSearch(kw) {
    const tk = await this.key();
    const r = await net.json(SITE + "/api/search", {
      method: "POST",
      headers: { "User-Agent": UA, "Referer": SITE + "/", "x-qp-k": tk, "Content-Type": "application/json" },
      data: { kw: kw, res: "merge", src: "all" },
      timeout: 20000
    });
    const merged = (r && r.data && r.data.merged_by_type) || {};
    const items = [];
    for (const p of PROVIDERS) {
      const arr = merged[p] || [];
      for (const e of arr) {
        const url = String((e && e.url) || "");
        const m = url.match(/\/s\/([^/?#&]+)/) || url.match(/[?&]surl=([^&#]+)/);
        if (!m) continue;
        const note = String((e && e.note) || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        items.push({
          provider: p,
          shareId: m[1],
          passcode: String((e && (e.password || e.passcode || e.pwd)) || "").trim(),
          note: note || (PNAME[p] + "分享"),
          date: String((e && e.datetime) || "").slice(0, 10)
        });
      }
    }
    return items;
  }

  encode(ref) {
    return "qp|" + ref.provider + "|" + ref.shareId + "|" + (ref.passcode || "") + "|" + encodeURIComponent(ref.note || "");
  }

  decode(id) {
    const p = String(id).split("|");
    return { provider: p[1], shareId: p[2], passcode: p[3] || "", note: decodeURIComponent(p[4] || "") };
  }

  async homeContent(filter) {
    return {
      class: [
        { type_id: "hot", type_name: "🔥 热搜关键词" }
      ]
    };
  }

  async homeVideoContent() {
    let kws = [];
    try {
      const tk = await this.key();
      const r = await net.json(SITE + "/api/hot-realtime", { headers: { "User-Agent": UA, "Referer": SITE + "/", "x-qp-k": tk } });
      const list = (r && r.data && r.data.list) || [];
      kws = list.map(x => (typeof x === "string" ? x : (x.keyword || x.word || x.title || x.name || ""))).filter(Boolean);
    } catch (e) {
      kws = [];
    }
    if (!kws.length) kws = ["SSS儿歌", "数字积木", "小猪佩奇", "汪汪队", "布鲁伊", "字母积木", "小鼠波波", "佩奇", "超级飞侠", "海底小纵队"];
    return { list: kws.slice(0, 20).map((k, i) => ({ vod_id: "kw|" + encodeURIComponent(k), vod_name: k, vod_pic: "", vod_remarks: "点我搜全网" })) };
  }

  async categoryContent(tid, pg, filter, extend) {
    return this.homeVideoContent();
  }

  async searchContent(key, quick, pg) {
    const items = await this.apiSearch(key);
    const list = items.slice(0, 120).map(it => ({
      vod_id: this.encode(it),
      vod_name: it.note,
      vod_pic: "",
      vod_remarks: PNAME[it.provider] + (it.date ? " · " + it.date : "")
    }));
    return { list };
  }

  async detailContent(ids) {
    const out = [];
    for (const id of ids) {
      if (String(id).startsWith("kw|")) {
        const kw = decodeURIComponent(String(id).slice(3));
        const r = await this.searchContent(kw, false, "1");
        const eps = r.list.slice(0, 40).map(it => {
          const ref = this.decode(it.vod_id);
          const play = "qpshare|" + encodeURIComponent(JSON.stringify({ provider: ref.provider, shareId: ref.shareId, passcode: ref.passcode }));
          return (it.vod_name + "｜" + PNAME[ref.provider]).replace(/\$|#/g, " ") + "$" + play;
        });
        out.push({
          vod_id: id,
          vod_name: "搜索：" + kw,
          vod_pic: "",
          vod_content: "共 " + r.list.length + " 条相关分享（点任一条播它的第一个文件；要选集请从搜索页进分享详情）",
          vod_play_from: "全盘搜",
          vod_play_url: eps.join("#")
        });
        continue;
      }
      const ref = this.decode(id);
      const files = ref.provider === "uc" ? await this.ucCatalog(ref) : await this.quarkCatalog(ref);
      if (!files.length) throw new Error("该分享里没有视频文件");
      const lines = [];
      const names = [];
      for (const f of files) {
        names.push((f.file_name || "视频").replace(/\$|#/g, " "));
      }
      lines.push(files.map((f, i) => names[i] + "$" + encodeURIComponent(JSON.stringify({
        p: ref.provider, fid: f.fid, name: f.file_name, size: f.size,
        sid: ref.shareId, pwd: ref.passcode, st: f.stoken, ft: f.share_fid_token, pdir: f.pdir_fid
      }))).join("#"));
      out.push({
        vod_id: id,
        vod_name: ref.note,
        vod_pic: "",
        vod_content: PNAME[ref.provider] + " 分享 · 共 " + files.length + " 个文件",
        vod_play_from: PNAME[ref.provider],
        vod_play_url: lines.join("$$$")
      });
    }
    return { list: out };
  }

  async playerContent(flag, id, vipFlags) {
    const raw = String(id);
    if (raw.startsWith("qpshare|")) {
      const sh = JSON.parse(decodeURIComponent(raw.slice(8)));
      const files = sh.provider === "uc"
        ? await this.ucCatalog({ shareId: sh.shareId, passcode: sh.passcode || "" })
        : await this.quarkCatalog({ shareId: sh.shareId, passcode: sh.passcode || "" });
      if (!files.length) throw new Error("该分享里没有媒体文件");
      const f = files[0];
      const ref = { p: sh.provider, fid: f.fid, fid_token: f.share_fid_token, sid: sh.shareId, pwd: sh.passcode || "", st: f.stoken, ft: f.share_fid_token, pdir: f.pdir_fid };
      return sh.provider === "uc" ? await this.resolveUc(ref) : await this.resolveQuark(ref);
    }
    let ref;
    try {
      ref = JSON.parse(decodeURIComponent(raw));
    } catch (e) {
      throw new Error("播放参数错误");
    }
    if (ref.p === "uc") return await this.resolveUc(ref);
    return await this.resolveQuark(ref);
  }

  // ---------- UC（免登） ----------
  async ucApi(path, data) {
    const headers = { "User-Agent": UC_UA, "Referer": "https://drive.uc.cn/" };
    const r = await net.json("https://pc-api.uc.cn/1/clouddrive/" + path, data
      ? { method: "POST", headers, data }
      : { headers });
    const j = r;
    if (!j || (j.status && j.status !== 200) || (j.code && j.code !== 0)) throw new Error("UC 分享请求失败");
    return j.data;
  }

  async ucCatalog(ref) {
    const d = await this.ucApi("share/sharepage/token?pr=UCBrowser&fr=pc", { pwd_id: ref.shareId, passcode: ref.passcode || "" });
    const stoken = d && d.stoken;
    if (!stoken) throw new Error("UC 分享失效或提取码错误");
    const list = [], seen = {};
    const queue = ["0"];
    let guard = 0;
    while (queue.length && guard++ < 40) {
      const pdir = queue.shift();
      for (let page = 1; page <= 10; page++) {
        const q = "share/sharepage/detail?" + [
          "pr=UCBrowser", "fr=pc", "pwd_id=" + encodeURIComponent(ref.shareId),
          "stoken=" + encodeURIComponent(stoken), "pdir_fid=" + encodeURIComponent(pdir),
          "force=0", "_page=" + page, "_size=100", "_fetch_total=1",
          "_sort=" + encodeURIComponent("file_type:asc,file_name:asc")
        ].join("&");
        const d2 = await this.ucApi(q, null);
        const arr = (d2 && d2.list) || [];
        for (const it of arr) {
          if (it.dir) { queue.push(it.fid); continue; }
          if (seen[String(it.fid)]) continue;
          if (!isVideo(it.file_name, it.obj_category)) continue;
          seen[String(it.fid)] = true;
          list.push({
            fid: it.fid, file_name: it.file_name, size: it.size,
            share_fid_token: it.share_fid_token || "",
            pdir_fid: it.pdir_fid == null ? pdir : it.pdir_fid,
            stoken
          });
        }
        if (arr.length < 100) break;
      }
    }
    return list.sort((a, b) => String(a.file_name).localeCompare(String(b.file_name)));
  }

  async resolveUc(ref) {
    const d = await this.ucApi("file/download?pr=UCBrowser&fr=pc", {
      fids: [ref.fid], fids_token: [ref.ft], pwd_id: ref.sid, stoken: ref.st, speedup_session: ""
    });
    const arr = Array.isArray(d) ? d : [d];
    const item = arr.find(x => x && String(x.fid) === String(ref.fid)) || arr[0];
    if (!item || !/^https?:\/\//i.test(item.download_url || "")) throw new Error("UC 下载地址获取失败");
    const url = item.download_url;
    return { parse: 0, url, header: { "User-Agent": UC_UA, "Referer": url + "\\", "Accept-Encoding": "identity" } };
  }

  // ---------- 夸克（需 cookie） ----------
  qHeaders() {
    return { "User-Agent": UA, "Cookie": this.quarkCookie || "", "Referer": "https://pan.quark.cn/" };
  }

  async qJson(url, opts) {
    const r = await net.req(url, opts);
    if (r.error) throw new Error(r.error);
    return JSON.parse(r.content || "{}");
  }

  async quarkToken(shareId, passcode) {
    const j = await this.qJson("https://drive-h.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc&uc_param_str=", {
      method: "POST", headers: this.qHeaders(), data: { pwd_id: shareId, passcode: passcode || "" }
    });
    if (j && j.status === 200 && j.data && j.data.stoken) return j.data.stoken;
    throw new Error("夸克分享令牌获取失败");
  }

  async quarkCatalog(ref) {
    const stoken = await this.quarkToken(ref.shareId, ref.passcode);
    const list = [], seen = {};
    const queue = ["0"];
    let guard = 0;
    const st = stoken.replace(/\+/g, "-").replace(/\//g, "_");
    while (queue.length && guard++ < 40) {
      const pdir = queue.shift();
      for (let page = 1; page <= 10; page++) {
        const q = [
          "pr=ucpro", "fr=pc", "uc_param_str=", "ver=2",
          "pwd_id=" + encodeURIComponent(ref.shareId), "stoken=" + encodeURIComponent(st),
          "pdir_fid=" + encodeURIComponent(pdir), "force=0", "_page=" + page, "_size=200",
          "_fetch_total=1", "_sort=" + encodeURIComponent("file_type:asc,file_name:asc")
        ].join("&");
        const j = await this.qJson("https://drive-h.quark.cn/1/clouddrive/share/sharepage/detail?" + q, { headers: this.qHeaders() });
        const arr = (j && j.data && j.data.list) || [];
        for (const it of arr) {
          if (it.dir) { queue.push(it.fid); continue; }
          if (seen[String(it.fid)]) continue;
          if (!isVideo(it.file_name, it.obj_category)) continue;
          seen[String(it.fid)] = true;
          list.push({
            fid: it.fid, file_name: it.file_name, size: it.size,
            share_fid_token: it.share_fid_token || "",
            pdir_fid: it.pdir_fid == null ? pdir : it.pdir_fid, stoken
          });
        }
        if (arr.length < 200) break;
      }
    }
    return list.sort((a, b) => String(a.file_name).localeCompare(String(b.file_name)));
  }

  async qFolder() {
    const q = "pr=ucpro&fr=pc&uc_param_str=";
    const j = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/file/sort?" + q + "&pdir_fid=0&_page=1&_size=50&_fetch_total=1&_fetch_sub_dirs=0&_sort=file_type:asc,updated_at:desc&fetch_all_file=1&fetch_risk_file_name=1", { headers: this.qHeaders() });
    const list = (j && j.data && j.data.list) || [];
    const f = list.find(x => x.dir && x.file_name === "ftv-cache");
    if (f) return f.fid;
    const c = await this.qJson("https://drive-pc.quark.cn/1/clouddrive/file?" + q, {
      method: "POST", headers: this.qHeaders(),
      data: { pdir_fid: "0", file_name: "ftv-cache", dir_path: "", dir_init_lock: false }
    });
    if (c && c.status === 200 && c.code === 0 && c.data) return c.data.fid;
    return "0";
  }

  async qSave(ref) {
    const toFid = await this.qFolder();
    if (!toFid || toFid === "0") throw new Error("夸克缓存目录创建失败（Cookie 可能失效）");
    const base = "https://drive-h.quark.cn/1/clouddrive/";
    const q = "pr=ucpro&fr=pc&uc_param_str=";
    const st = (ref.st || "").replace(/\+/g, "-").replace(/\//g, "_");
    const body = {
      fid_list: [ref.fid], fid_token_list: [ref.ft], pdir_fid: ref.pdir || "0",
      pwd_id: ref.sid, scene: "link", stoken: st, to_pdir_fid: toFid
    };
    const j = await this.qJson(base + "share/sharepage/save?" + q, { method: "POST", headers: this.qHeaders(), data: body });
    if (!j || (j.code != null && Number(j.code) !== 0) || (j.status != null && Number(j.status) !== 200)) {
      throw new Error("夸克转存失败：" + ((j && (j.message || j.msg)) || ""));
    }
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
      const t = await this.qJson(base + "task?" + q + "&task_id=" + encodeURIComponent(String(taskId)) + "&retry_index=" + i, { headers: this.qHeaders() });
      fid = pick(t);
      if (fid) return fid;
    }
    throw new Error("夸克转存超时");
  }

  async resolveQuark(ref) {
    if (!this.quarkCookie) throw new Error("夸克需先填 Cookie：设置 → 站点「🌸全盘搜」→ ext 里加 {\"quark_cookie\":\"...\"}");
    const myFid = await this.qSave(ref);
    const base = "https://drive-pc.quark.cn/1/clouddrive/";
    const play = await this.qJson(base + "file/v2/play?pr=ucpro&fr=pc&uc_param_str=", {
      method: "POST", headers: this.qHeaders(),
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
}
