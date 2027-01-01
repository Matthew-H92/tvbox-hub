// B站儿童英语 · FongMi 5.9.9 模块蜘蛛（QuickJS）
// 列表/搜索走 B站 wbi 搜索，详情取分P，播放取 mp4 直链。
import {Spider, net, md5X} from "catvod";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const H = { "User-Agent": UA, "Referer": "https://www.bilibili.com/" };
const MIXIN_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];

const CATS = [
  { tid: "en_song", name: "🍼 英语儿歌" },
  { tid: "en_cartoon", name: "🐣 英语启蒙动画" },
  { tid: "phonics", name: "🔤 自然拼读" },
  { tid: "en_story", name: "📖 英语绘本故事" },
  { tid: "kids_zh", name: "🧸 中文低幼动画" }
];

const KEYWORDS = {
  en_song: "英文儿歌 启蒙",
  en_cartoon: "英语启蒙动画",
  phonics: "自然拼读 动画",
  en_story: "英语绘本 故事 动画",
  kids_zh: "低幼 动画"
};

function clean(text) {
  return String(text || "").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'");
}

// 分P名里若含 # 或 $ 会切坏 vod_play_url（FongMi 按 # 拆集、按 $ 拆名/地址），详情页直接崩，这里换成全角
function safeName(text) {
  return clean(text).replace(/\$/g, "＄").replace(/#/g, "＃").replace(/[\r\n]+/g, " ").trim();
}

function fixPic(pic) {
  const p = String(pic || "");
  if (!p) return "";
  if (p.startsWith("//")) return "https:" + p;
  return p;
}

export default class Bili extends Spider {
  constructor() {
    super();
    this.wbi = null;
    this.wbiAt = 0;
  }

  async key() {
    const now = Date.now();
    if (this.wbi && now - this.wbiAt < 3600 * 1000) return this.wbi;
    const r = await net.json("https://api.bilibili.com/x/web-interface/nav", { headers: H });
    const img = r && r.data && r.data.wbi_img;
    if (!img) throw new Error("B站 wbi 获取失败");
    const a = img.img_url.split("/").pop().split(".")[0];
    const b = img.sub_url.split("/").pop().split(".")[0];
    const raw = a + b;
    this.wbi = MIXIN_TAB.map(i => raw[i]).join("").slice(0, 32);
    this.wbiAt = now;
    return this.wbi;
  }

  async sign(params) {
    const key = await this.key();
    const p = Object.assign({}, params, { wts: Math.floor(Date.now() / 1000) });
    const q = Object.keys(p).sort().map(k => {
      const v = String(p[k]).replace(/[!'()*]/g, "");
      return encodeURIComponent(k) + "=" + encodeURIComponent(v);
    }).join("&");
    return q + "&w_rid=" + md5X(q + key);
  }

  async searchVideo(kw, page) {
    const qs = await this.sign({ search_type: "video", keyword: kw, page: page || 1 });
    const r = await net.json("https://api.bilibili.com/x/web-interface/wbi/search/type?" + qs, { headers: H });
    const data = (r && r.data) || {};
    const list = (data.result || []).filter(it => it && it.bvid).map(it => ({
      vod_id: it.bvid,
      vod_name: safeName(it.title),
      vod_pic: fixPic(it.pic),
      vod_remarks: (it.author || "") + " · " + (it.duration || ""),
      vod_content: (it.description || "").slice(0, 200)
    }));
    return { list, page: Number(page || 1), pagecount: Number(data.numPages || 1), limit: 20, total: Number(data.numResults || list.length) };
  }

  homeContent(filter) {
    return {
      class: CATS.map(c => ({ type_id: c.tid, type_name: c.name })),
      filters: {}
    };
  }

  async homeVideoContent() {
    const r = await this.searchVideo(KEYWORDS.en_song, 1);
    return { list: r.list.slice(0, 12) };
  }

  async categoryContent(tid, pg, filter, extend) {
    const kw = KEYWORDS[tid] || KEYWORDS.en_song;
    return this.searchVideo(kw, pg);
  }

  async searchContent(key, quick, pg) {
    const r = await this.searchVideo(key, pg || 1);
    return { list: r.list };
  }

  async detailContent(ids) {
    const list = [];
    for (const id of ids) {
      const bv = String(id).split("|")[0];
      const r = await net.json("https://api.bilibili.com/x/web-interface/view?bvid=" + encodeURIComponent(bv), { headers: H });
      const d = (r && r.data) || {};
      const pages = (d.pages || []);
      const eps = pages.map(p => safeName(p.part || ("P" + p.page)) + "$" + bv + "|" + p.cid);
      list.push({
        vod_id: bv,
        vod_name: safeName(d.title),
        vod_pic: fixPic(d.pic),
        vod_content: "UP主：" + ((d.owner || {}).name || "") + "\n" + clean(d.desc || "").slice(0, 400),
        vod_remarks: pages.length + " 个分P",
        vod_play_from: "B站",
        vod_play_url: eps.join("#")
      });
    }
    return { list };
  }

  async playerContent(flag, id, vipFlags) {
    const parts = String(id).split("|");
    const bv = parts[0];
    const cid = parts[1];
    const qs = "bvid=" + encodeURIComponent(bv) + "&cid=" + encodeURIComponent(cid || "") + "&qn=64&fnval=1&fourk=0&platform=html5&high_quality=1";
    const r = await net.json("https://api.bilibili.com/x/player/playurl?" + qs, { headers: H });
    const d = (r && r.data) || {};
    const durl = (d.durl || [])[0] || {};
    if (!durl.url) throw new Error("B站播放地址获取失败");
    return {
      parse: 0,
      url: durl.url,
      header: { "User-Agent": UA, "Referer": "https://www.bilibili.com/" }
    };
  }
}
