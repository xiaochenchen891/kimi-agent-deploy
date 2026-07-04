import { createRequire } from "module"; const require = createRequire(import.meta.url);
var __getOwnPropNames = Object.getOwnPropertyNames;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// node_modules/dotenv/lib/main.js
var require_main = __commonJS({
  "node_modules/dotenv/lib/main.js"(exports, module) {
    var fs2 = __require("fs");
    var path2 = __require("path");
    var os = __require("os");
    var crypto = __require("crypto");
    var TIPS = [
      "\u25C8 encrypted .env [www.dotenvx.com]",
      "\u25C8 secrets for agents [www.dotenvx.com]",
      "\u2301 auth for agents [www.vestauth.com]",
      "\u2318 custom filepath { path: '/custom/path/.env' }",
      "\u2318 enable debugging { debug: true }",
      "\u2318 override existing { override: true }",
      "\u2318 suppress logs { quiet: true }",
      "\u2318 multiple files { path: ['.env.local', '.env'] }"
    ];
    function _getRandomTip() {
      return TIPS[Math.floor(Math.random() * TIPS.length)];
    }
    function parseBoolean(value) {
      if (typeof value === "string") {
        return !["false", "0", "no", "off", ""].includes(value.toLowerCase());
      }
      return Boolean(value);
    }
    function supportsAnsi() {
      return process.stdout.isTTY;
    }
    function dim(text) {
      return supportsAnsi() ? `\x1B[2m${text}\x1B[0m` : text;
    }
    var LINE = /(?:^|^)\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?(?:$|$)/mg;
    function parse(src) {
      const obj = {};
      let lines = src.toString();
      lines = lines.replace(/\r\n?/mg, "\n");
      let match;
      while ((match = LINE.exec(lines)) != null) {
        const key = match[1];
        let value = match[2] || "";
        value = value.trim();
        const maybeQuote = value[0];
        value = value.replace(/^(['"`])([\s\S]*)\1$/mg, "$2");
        if (maybeQuote === '"') {
          value = value.replace(/\\n/g, "\n");
          value = value.replace(/\\r/g, "\r");
        }
        obj[key] = value;
      }
      return obj;
    }
    function _parseVault(options) {
      options = options || {};
      const vaultPath = _vaultPath(options);
      options.path = vaultPath;
      const result = DotenvModule.configDotenv(options);
      if (!result.parsed) {
        const err = new Error(`MISSING_DATA: Cannot parse ${vaultPath} for an unknown reason`);
        err.code = "MISSING_DATA";
        throw err;
      }
      const keys = _dotenvKey(options).split(",");
      const length = keys.length;
      let decrypted;
      for (let i = 0; i < length; i++) {
        try {
          const key = keys[i].trim();
          const attrs = _instructions(result, key);
          decrypted = DotenvModule.decrypt(attrs.ciphertext, attrs.key);
          break;
        } catch (error) {
          if (i + 1 >= length) {
            throw error;
          }
        }
      }
      return DotenvModule.parse(decrypted);
    }
    function _warn(message) {
      console.error(`\u26A0 ${message}`);
    }
    function _debug(message) {
      console.log(`\u2506 ${message}`);
    }
    function _log(message) {
      console.log(`\u25C7 ${message}`);
    }
    function _dotenvKey(options) {
      if (options && options.DOTENV_KEY && options.DOTENV_KEY.length > 0) {
        return options.DOTENV_KEY;
      }
      if (process.env.DOTENV_KEY && process.env.DOTENV_KEY.length > 0) {
        return process.env.DOTENV_KEY;
      }
      return "";
    }
    function _instructions(result, dotenvKey) {
      let uri;
      try {
        uri = new URL(dotenvKey);
      } catch (error) {
        if (error.code === "ERR_INVALID_URL") {
          const err = new Error("INVALID_DOTENV_KEY: Wrong format. Must be in valid uri format like dotenv://:key_1234@dotenvx.com/vault/.env.vault?environment=development");
          err.code = "INVALID_DOTENV_KEY";
          throw err;
        }
        throw error;
      }
      const key = uri.password;
      if (!key) {
        const err = new Error("INVALID_DOTENV_KEY: Missing key part");
        err.code = "INVALID_DOTENV_KEY";
        throw err;
      }
      const environment = uri.searchParams.get("environment");
      if (!environment) {
        const err = new Error("INVALID_DOTENV_KEY: Missing environment part");
        err.code = "INVALID_DOTENV_KEY";
        throw err;
      }
      const environmentKey = `DOTENV_VAULT_${environment.toUpperCase()}`;
      const ciphertext = result.parsed[environmentKey];
      if (!ciphertext) {
        const err = new Error(`NOT_FOUND_DOTENV_ENVIRONMENT: Cannot locate environment ${environmentKey} in your .env.vault file.`);
        err.code = "NOT_FOUND_DOTENV_ENVIRONMENT";
        throw err;
      }
      return { ciphertext, key };
    }
    function _vaultPath(options) {
      let possibleVaultPath = null;
      if (options && options.path && options.path.length > 0) {
        if (Array.isArray(options.path)) {
          for (const filepath of options.path) {
            if (fs2.existsSync(filepath)) {
              possibleVaultPath = filepath.endsWith(".vault") ? filepath : `${filepath}.vault`;
            }
          }
        } else {
          possibleVaultPath = options.path.endsWith(".vault") ? options.path : `${options.path}.vault`;
        }
      } else {
        possibleVaultPath = path2.resolve(process.cwd(), ".env.vault");
      }
      if (fs2.existsSync(possibleVaultPath)) {
        return possibleVaultPath;
      }
      return null;
    }
    function _resolveHome(envPath) {
      return envPath[0] === "~" ? path2.join(os.homedir(), envPath.slice(1)) : envPath;
    }
    function _configVault(options) {
      const debug = parseBoolean(process.env.DOTENV_CONFIG_DEBUG || options && options.debug);
      const quiet = parseBoolean(process.env.DOTENV_CONFIG_QUIET || options && options.quiet);
      if (debug || !quiet) {
        _log("loading env from encrypted .env.vault");
      }
      const parsed = DotenvModule._parseVault(options);
      let processEnv = process.env;
      if (options && options.processEnv != null) {
        processEnv = options.processEnv;
      }
      DotenvModule.populate(processEnv, parsed, options);
      return { parsed };
    }
    function configDotenv(options) {
      const dotenvPath = path2.resolve(process.cwd(), ".env");
      let encoding = "utf8";
      let processEnv = process.env;
      if (options && options.processEnv != null) {
        processEnv = options.processEnv;
      }
      let debug = parseBoolean(processEnv.DOTENV_CONFIG_DEBUG || options && options.debug);
      let quiet = parseBoolean(processEnv.DOTENV_CONFIG_QUIET || options && options.quiet);
      if (options && options.encoding) {
        encoding = options.encoding;
      } else {
        if (debug) {
          _debug("no encoding is specified (UTF-8 is used by default)");
        }
      }
      let optionPaths = [dotenvPath];
      if (options && options.path) {
        if (!Array.isArray(options.path)) {
          optionPaths = [_resolveHome(options.path)];
        } else {
          optionPaths = [];
          for (const filepath of options.path) {
            optionPaths.push(_resolveHome(filepath));
          }
        }
      }
      let lastError;
      const parsedAll = {};
      for (const path3 of optionPaths) {
        try {
          const parsed = DotenvModule.parse(fs2.readFileSync(path3, { encoding }));
          DotenvModule.populate(parsedAll, parsed, options);
        } catch (e) {
          if (debug) {
            _debug(`failed to load ${path3} ${e.message}`);
          }
          lastError = e;
        }
      }
      const populated = DotenvModule.populate(processEnv, parsedAll, options);
      debug = parseBoolean(processEnv.DOTENV_CONFIG_DEBUG || debug);
      quiet = parseBoolean(processEnv.DOTENV_CONFIG_QUIET || quiet);
      if (debug || !quiet) {
        const keysCount = Object.keys(populated).length;
        const shortPaths = [];
        for (const filePath of optionPaths) {
          try {
            const relative = path2.relative(process.cwd(), filePath);
            shortPaths.push(relative);
          } catch (e) {
            if (debug) {
              _debug(`failed to load ${filePath} ${e.message}`);
            }
            lastError = e;
          }
        }
        _log(`injected env (${keysCount}) from ${shortPaths.join(",")} ${dim(`// tip: ${_getRandomTip()}`)}`);
      }
      if (lastError) {
        return { parsed: parsedAll, error: lastError };
      } else {
        return { parsed: parsedAll };
      }
    }
    function config(options) {
      if (_dotenvKey(options).length === 0) {
        return DotenvModule.configDotenv(options);
      }
      const vaultPath = _vaultPath(options);
      if (!vaultPath) {
        _warn(`you set DOTENV_KEY but you are missing a .env.vault file at ${vaultPath}`);
        return DotenvModule.configDotenv(options);
      }
      return DotenvModule._configVault(options);
    }
    function decrypt(encrypted, keyStr) {
      const key = Buffer.from(keyStr.slice(-64), "hex");
      let ciphertext = Buffer.from(encrypted, "base64");
      const nonce = ciphertext.subarray(0, 12);
      const authTag = ciphertext.subarray(-16);
      ciphertext = ciphertext.subarray(12, -16);
      try {
        const aesgcm = crypto.createDecipheriv("aes-256-gcm", key, nonce);
        aesgcm.setAuthTag(authTag);
        return `${aesgcm.update(ciphertext)}${aesgcm.final()}`;
      } catch (error) {
        const isRange = error instanceof RangeError;
        const invalidKeyLength = error.message === "Invalid key length";
        const decryptionFailed = error.message === "Unsupported state or unable to authenticate data";
        if (isRange || invalidKeyLength) {
          const err = new Error("INVALID_DOTENV_KEY: It must be 64 characters long (or more)");
          err.code = "INVALID_DOTENV_KEY";
          throw err;
        } else if (decryptionFailed) {
          const err = new Error("DECRYPTION_FAILED: Please check your DOTENV_KEY");
          err.code = "DECRYPTION_FAILED";
          throw err;
        } else {
          throw error;
        }
      }
    }
    function populate(processEnv, parsed, options = {}) {
      const debug = Boolean(options && options.debug);
      const override = Boolean(options && options.override);
      const populated = {};
      if (typeof parsed !== "object") {
        const err = new Error("OBJECT_REQUIRED: Please check the processEnv argument being passed to populate");
        err.code = "OBJECT_REQUIRED";
        throw err;
      }
      for (const key of Object.keys(parsed)) {
        if (Object.prototype.hasOwnProperty.call(processEnv, key)) {
          if (override === true) {
            processEnv[key] = parsed[key];
            populated[key] = parsed[key];
          }
          if (debug) {
            if (override === true) {
              _debug(`"${key}" is already defined and WAS overwritten`);
            } else {
              _debug(`"${key}" is already defined and was NOT overwritten`);
            }
          }
        } else {
          processEnv[key] = parsed[key];
          populated[key] = parsed[key];
        }
      }
      return populated;
    }
    var DotenvModule = {
      configDotenv,
      _configVault,
      _parseVault,
      config,
      decrypt,
      parse,
      populate
    };
    module.exports.configDotenv = DotenvModule.configDotenv;
    module.exports._configVault = DotenvModule._configVault;
    module.exports._parseVault = DotenvModule._parseVault;
    module.exports.config = DotenvModule.config;
    module.exports.decrypt = DotenvModule.decrypt;
    module.exports.parse = DotenvModule.parse;
    module.exports.populate = DotenvModule.populate;
    module.exports = DotenvModule;
  }
});

// node_modules/dotenv/lib/env-options.js
var require_env_options = __commonJS({
  "node_modules/dotenv/lib/env-options.js"(exports, module) {
    var options = {};
    if (process.env.DOTENV_CONFIG_ENCODING != null) {
      options.encoding = process.env.DOTENV_CONFIG_ENCODING;
    }
    if (process.env.DOTENV_CONFIG_PATH != null) {
      options.path = process.env.DOTENV_CONFIG_PATH;
    }
    if (process.env.DOTENV_CONFIG_QUIET != null) {
      options.quiet = process.env.DOTENV_CONFIG_QUIET;
    }
    if (process.env.DOTENV_CONFIG_DEBUG != null) {
      options.debug = process.env.DOTENV_CONFIG_DEBUG;
    }
    if (process.env.DOTENV_CONFIG_OVERRIDE != null) {
      options.override = process.env.DOTENV_CONFIG_OVERRIDE;
    }
    if (process.env.DOTENV_CONFIG_DOTENV_KEY != null) {
      options.DOTENV_KEY = process.env.DOTENV_CONFIG_DOTENV_KEY;
    }
    module.exports = options;
  }
});

// node_modules/dotenv/lib/cli-options.js
var require_cli_options = __commonJS({
  "node_modules/dotenv/lib/cli-options.js"(exports, module) {
    var re = /^dotenv_config_(encoding|path|quiet|debug|override|DOTENV_KEY)=(.+)$/;
    module.exports = function optionMatcher(args) {
      const options = args.reduce(function(acc, cur) {
        const matches = cur.match(re);
        if (matches) {
          acc[matches[1]] = matches[2];
        }
        return acc;
      }, {});
      if (!("quiet" in options)) {
        options.quiet = "true";
      }
      return options;
    };
  }
});

// node_modules/dotenv/config.js
(function() {
  require_main().config(
    Object.assign(
      {},
      require_env_options(),
      require_cli_options()(process.argv)
    )
  );
})();

// scripts/find-practical-best.ts
import fs from "node:fs";
import path from "node:path";

// api/lib/config/market-config.ts
var DEFAULT_MARKET_CONFIG = {
  marketSentimentTTL: 5 * 60 * 1e3,
  tushareTimeoutMs: 5e3,
  sinaTimeoutMs: 8e3,
  defaultFocusSectorKeywords: "AI,CPO,\u5149\u6A21\u5757,\u7B97\u529B,\u5149\u901A\u4FE1,\u5149\u523B,\u6DB2\u51B7,\u94DC\u7F06,\u82AF\u7247,\u534A\u5BFC\u4F53,\u5B58\u50A8,\u5C01\u6D4B,PCB,\u670D\u52A1\u5668,\u901A\u4FE1",
  usConceptLeaders: [
    // AI / 算力 / 半导体
    { symbol: "nvda", label: "AI\u7B97\u529B\u82AF\u7247", name: "\u82F1\u4F1F\u8FBE" },
    { symbol: "amd", label: "AI\u7B97\u529B\u82AF\u7247", name: "AMD" },
    { symbol: "smci", label: "AI\u670D\u52A1\u5668", name: "\u8D85\u5FAE\u7535\u8111" },
    { symbol: "avgo", label: "AI\u82AF\u7247/\u901A\u4FE1", name: "\u535A\u901A" },
    { symbol: "arm", label: "\u82AF\u7247IP", name: "ARM" },
    { symbol: "mu", label: "\u5B58\u50A8\u82AF\u7247", name: "\u7F8E\u5149\u79D1\u6280" },
    { symbol: "tsm", label: "\u6676\u5706\u4EE3\u5DE5", name: "\u53F0\u79EF\u7535" },
    { symbol: "pltr", label: "AI\u8F6F\u4EF6/\u5927\u6570\u636E", name: "Palantir" },
    // 新能源车 / 锂矿
    { symbol: "tsla", label: "\u65B0\u80FD\u6E90\u8F66", name: "\u7279\u65AF\u62C9" },
    { symbol: "alb", label: "\u9502\u77FF/\u9502\u7535", name: "\u96C5\u4FDD\u5316\u5DE5" },
    { symbol: "sgml", label: "\u9502\u77FF/\u9502\u7535", name: "Sigma Lithium" }
  ],
  marketScoreRules: [
    // 极端强势：涨停极多且跌停极少
    { limitUpGt: 100, limitDownLt: 10, score: 85 },
    // 强势：涨停较多且跌停少
    { limitUpGt: 50, limitDownLt: 20, score: 70 },
    // 偏强：涨停/上涨家数明显占优
    { limitUpGt: 20, limitDownLt: 30, score: 60 },
    // 高涨停 + 中等跌停（如 60/30 的真实行情）
    { limitUpGt: 50, limitDownLt: 50, score: 55 },
    // 低涨停/上涨 + 跌停极少
    { limitUpGt: 0, limitDownLt: 10, score: 55 },
    // 中性偏多：涨跌家数均 moderate
    { limitUpGt: 20, limitDownLt: 50, score: 50 },
    // 中性平衡：涨跌家数都在 10~50 之间
    { limitUpGt: 10, limitDownGt: 10, limitUpLt: 50, limitDownLt: 50, score: 45 },
    // 低跌停 + 涨停极少
    { limitDownGt: 0, limitUpLt: 10, score: 45 },
    // 偏弱：跌停较多
    { limitDownGt: 20, limitUpLt: 50, score: 30 },
    // 弱势：跌停很多且涨停少
    { limitDownGt: 50, limitUpLt: 20, score: 20 },
    // 极端弱势：跌停极多且涨停极少
    { limitDownGt: 100, limitUpLt: 10, score: 10 }
  ],
  // 无规则匹配时的默认市场综合分（避免在正常但温和的交易日返回 null）
  defaultMarketScore: 50
};
var configuredMarketConfig = DEFAULT_MARKET_CONFIG;
function getMarketConfig() {
  return configuredMarketConfig;
}

// api/lib/config/data-source-config.ts
var DEFAULT_DATA_SOURCE_CONFIG = {
  tushare: {
    baseUrl: "https://api.tushare.pro",
    timeoutMs: 5e3
  },
  sina: {
    hotNewsUrl: () => `https://zhibo.sina.com.cn/api/zhibo/feed?callback=liveCallback&page=1&page_size=20&zhibo_id=152&tag_id=0&dire=2&dpc=1&_=${Date.now()}`,
    announcementsUrl: (shortCode) => `https://vip.stock.finance.sina.com.cn/corp/view/vCB_AllBulletin.php?stockid=${shortCode}`,
    announcementBaseUrl: "https://vip.stock.finance.sina.com.cn",
    usConceptUrl: (symbols) => `https://hq.sinajs.cn/list=${symbols}`,
    industryRankingUrl: "https://vip.stock.finance.sina.com.cn/q/view/newSinaHy.php",
    referer: "https://finance.sina.com.cn/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8e3,
    hotNewsCount: 15,
    announcementCount: 10
  },
  eastmoney: {
    gubaListUrl: (stockCode) => `https://guba.eastmoney.com/list,${stockCode}.html`,
    suggestUrl: (input, type, count) => `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(input)}&type=${type}&count=${count}`,
    financeArticleUrl: (code) => `https://finance.eastmoney.com/a/${code}.html`,
    gubaNewsUrl: (id, barCode) => barCode ? `https://guba.eastmoney.com/news,${id},${barCode}.html` : `https://guba.eastmoney.com/news/${id}.html`,
    futuresPositionCodeUrl: "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_FUTU_POSITIONCODE&columns=TRADE_MARKET_CODE,TRADE_CODE,TRADE_TYPE,SECURITY_CODE,IS_MAINCODE&pageNumber=1&pageSize=500&sortColumns=IS_MAINCODE,SECURITY_CODE&sortTypes=1,-1&source=WEB&client=WEB",
    futuresDailyPositionUrl: (filter) => `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_FUTU_DAILYPOSITION&columns=ALL&filter=${encodeURIComponent(filter)}&pageNumber=1&pageSize=20&source=WEB&client=WEB`,
    reportListUrl: (code, beginTime, endTime, pageSize) => `https://reportapi.eastmoney.com/report/list?industryCode=*&pageNo=1&pageSize=${pageSize}&code=${code}&beginTime=${beginTime}&endTime=${endTime}&qType=0`,
    reportArticleUrl: (infoCode) => `https://data.eastmoney.com/report/zw_stock.jshtml?infocode=${infoCode}`,
    orgSurveyUrl: (code, pageSize) => `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_ORG_SURVEY&columns=ALL&filter=(SECURITY_CODE="${code}")&pageNumber=1&pageSize=${pageSize}&sortColumns=NOTICE_DATE&sortTypes=-1`,
    noticeDetailUrl: (code, noticeId) => `https://data.eastmoney.com/notices/detail/${code}/${noticeId}.html`,
    sectorRankingUrl: (fs2, fid, fields, pz = 500) => `https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=${pz}&po=1&np=1&fltt=2&invt=2&fid=${fid}&fs=${encodeURIComponent(fs2)}&fields=${fields}`,
    referer: "https://data.eastmoney.com/",
    userAgent: "Mozilla/5.0",
    timeoutMs: 8e3
  },
  xueqiu: {
    searchUrl: (keyword) => `https://xueqiu.com/query/v1/search/web.json?count=10&q=${encodeURIComponent(keyword)}&page=1&sort=time`,
    referer: "https://xueqiu.com/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8e3,
    count: 5,
    cookie: process.env.XUEQIU_COOKIE
  },
  tonghuashun: {
    newsUrl: (code) => `https://stockpage.10jqka.com.cn/${code}/news/`,
    referer: "https://stockpage.10jqka.com.cn/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8e3,
    count: 5
  },
  sinaGuba: {
    listUrl: (code) => `https://guba.sina.com.cn/?s=bar&name=${code}`,
    threadUrl: (tid, bid) => `https://guba.sina.com.cn/?s=thread&tid=${tid}&bid=${bid}`,
    referer: "https://guba.sina.com.cn/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    timeoutMs: 8e3,
    count: 8
  },
  searxng: {
    searchUrl: (q) => `http://searxng:8080/search?q=${encodeURIComponent(q)}&format=json`,
    timeoutMs: 15e3,
    count: 6
  },
  tencent: {
    realtimeUrl: (codes) => `http://qt.gtimg.cn/q=${codes}`,
    referer: "http://qt.gtimg.cn/",
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
  },
  futures: {
    contracts: ["IF", "IC", "IM", "IH"],
    brokerNames: ["\u4E2D\u4FE1\u671F\u8D27"],
    requiredContracts: 4
  },
  sectorFallback: {
    "600519.SH": { name: "\u8D35\u5DDE\u8305\u53F0", industry: "\u98DF\u54C1\u996E\u6599" },
    "000858.SZ": { name: "\u4E94\u7CAE\u6DB2", industry: "\u98DF\u54C1\u996E\u6599" },
    "002594.SZ": { name: "\u6BD4\u4E9A\u8FEA", industry: "\u6C7D\u8F66" },
    "300750.SZ": { name: "\u5B81\u5FB7\u65F6\u4EE3", industry: "\u7535\u6C14\u8BBE\u5907" },
    "600036.SH": { name: "\u62DB\u5546\u94F6\u884C", industry: "\u94F6\u884C" },
    "000001.SZ": { name: "\u5E73\u5B89\u94F6\u884C", industry: "\u94F6\u884C" },
    "600276.SH": { name: "\u6052\u745E\u533B\u836F", industry: "\u533B\u836F" },
    "000333.SZ": { name: "\u7F8E\u7684\u96C6\u56E2", industry: "\u5BB6\u7528\u7535\u5668" },
    "600900.SH": { name: "\u957F\u6C5F\u7535\u529B", industry: "\u7535\u529B" },
    "688981.SH": { name: "\u4E2D\u82AF\u56FD\u9645", industry: "\u534A\u5BFC\u4F53" },
    "603501.SH": { name: "\u97E6\u5C14\u80A1\u4EFD", industry: "\u534A\u5BFC\u4F53" },
    "000063.SZ": { name: "\u4E2D\u5174\u901A\u8BAF", industry: "\u901A\u4FE1" },
    "600570.SH": { name: "\u6052\u751F\u7535\u5B50", industry: "\u8BA1\u7B97\u673A" },
    "300059.SZ": { name: "\u4E1C\u65B9\u8D22\u5BCC", industry: "\u8BC1\u5238" },
    "601318.SH": { name: "\u4E2D\u56FD\u5E73\u5B89", industry: "\u4FDD\u9669" }
  },
  regex: {
    style: /^同花顺/,
    mainlineSector: /CPO|光模块|光通信|芯片|半导体|存储|封测|PCB|算力|服务器|AI|液冷|铜缆/i,
    excludeConcept: /^(同花顺|融资融券)|昨日|\(A股\)$|指数|主板|股通|QFII|重仓|贝塔值|减持新规|新高|强势|近期|百日|专精特新|国企改革/
  },
  aiConceptKeywords: [
    "AI",
    "\u4EBA\u5DE5\u667A\u80FD",
    "CPO",
    "\u5149\u6A21\u5757",
    "\u5149\u901A\u4FE1",
    "\u5149\u523B",
    "\u82AF\u7247",
    "\u534A\u5BFC\u4F53",
    "\u5B58\u50A8",
    "\u5C01\u6D4B",
    "PCB",
    "\u7B97\u529B",
    "\u670D\u52A1\u5668",
    "\u6DB2\u51B7",
    "\u94DC\u7F06",
    "\u6570\u636E\u4E2D\u5FC3",
    "\u4E91\u8BA1\u7B97",
    "\u8FB9\u7F18\u8BA1\u7B97"
  ],
  mainlineSectorOverlapThreshold: 0.3
};
var configuredDataSourceConfig = DEFAULT_DATA_SOURCE_CONFIG;
function getDataSourceConfig() {
  return configuredDataSourceConfig;
}

// api/lib/tushare.ts
var { baseUrl: TUSHARE_API_URL } = getDataSourceConfig().tushare;
async function callTushare(apiName, params, fields) {
  const token = process.env.TUSHARE_TOKEN;
  if (!token) throw new Error("TUSHARE_TOKEN \u672A\u914D\u7F6E");
  const body = { api_name: apiName, token, params };
  if (fields) body.fields = fields;
  const marketConfig = getMarketConfig();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), marketConfig.tushareTimeoutMs);
  const res = await fetch(TUSHARE_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: ctrl.signal
  });
  clearTimeout(timer);
  if (!res.ok) throw new Error(`Tushare HTTP ${res.status}`);
  const json = await res.json();
  if (json.code !== 0) throw new Error(`Tushare [${apiName}]: ${json.msg || "\u9519\u8BEF"}`);
  if (!json.data?.items) throw new Error(`Tushare [${apiName}] \u6570\u636E\u4E3A\u7A7A`);
  return json;
}

// api/lib/trade-calendar.ts
var ONE_DAY_MS = 24 * 60 * 60 * 1e3;
var LATEST_DATE_TTL_MS = 30 * 60 * 1e3;

// api/lib/momentum-pullback/cache.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
var CACHE_DIR = process.env.TUSHARE_CACHE_DIR || join(process.cwd(), ".cache", "tushare");
function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}
function marketCachePath(date) {
  ensureDir(join(CACHE_DIR, "market"));
  return join(CACHE_DIR, "market", `${date}.json`);
}
function getCachedMarketDaily(date) {
  const path2 = marketCachePath(date);
  if (!existsSync(path2)) return void 0;
  try {
    const json = JSON.parse(readFileSync(path2, "utf-8"));
    if (Array.isArray(json)) return json;
  } catch {
    return void 0;
  }
  return void 0;
}
function setCachedMarketDaily(date, items) {
  if (!items || items.length === 0) return;
  const path2 = marketCachePath(date);
  try {
    writeFileSync(path2, JSON.stringify(items));
  } catch (e) {
    console.warn(`[momentum-pullback cache] \u5199\u5165\u5931\u8D25 ${path2}:`, e.message);
  }
}

// api/lib/momentum-pullback/fetcher.ts
var DAILY_FIELDS = "ts_code,trade_date,open,high,low,close,vol,amount";
function toMarketBar(item) {
  return {
    ticker: String(item[0]),
    date: String(item[1]),
    open: Number(item[2]),
    high: Number(item[3]),
    low: Number(item[4]),
    close: Number(item[5]),
    vol: Number(item[6]),
    amount: Number(item[7])
  };
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function fetchMarketDailyWithCache(date) {
  let items = getCachedMarketDaily(date);
  if (items !== void 0) return items;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await callTushare("daily", { trade_date: date }, DAILY_FIELDS);
      items = res.data?.items || [];
      setCachedMarketDaily(date, items);
      return items;
    } catch (e) {
      lastError = e;
      const msg = e?.message || "";
      if (msg.includes("\u9891\u7387\u8D85\u9650") || msg.includes("\u8BBF\u95EE\u63A5\u53E3") || msg.includes("500\u6B21")) {
        console.warn(`[momentum-pullback] daily ${date} \u9891\u7387\u8D85\u9650\uFF0C\u7B49\u5F85\u91CD\u8BD5 ${attempt + 1}/3`);
        await sleep(5e3 + attempt * 5e3);
      } else if (msg.includes("aborted") || msg.includes("fetch failed")) {
        await sleep(2e3 + attempt * 2e3);
      } else {
        break;
      }
    }
  }
  throw lastError;
}
async function fetchMarketDailyHistory(tradeDates, concurrency = 5) {
  const map = /* @__PURE__ */ new Map();
  let idx = 0;
  async function worker() {
    while (idx < tradeDates.length) {
      const date = tradeDates[idx++];
      try {
        const items = await fetchMarketDailyWithCache(date);
        for (const item of items) {
          const bar = toMarketBar(item);
          if (!map.has(bar.ticker)) map.set(bar.ticker, []);
          map.get(bar.ticker).push(bar);
        }
      } catch (e) {
        console.warn(`[momentum-pullback] daily ${date} \u5931\u8D25:`, e.message);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  for (const [ticker, bars] of map) {
    const sorted = bars.sort((a, b) => a.date.localeCompare(b.date)).filter((b, i, arr) => i === 0 || b.date !== arr[i - 1].date);
    map.set(ticker, sorted);
  }
  return map;
}
function computeMarketBreadth(allBars, tradeDates) {
  const result = /* @__PURE__ */ new Map();
  for (const date of tradeDates) {
    result.set(date, { advancers: 0, decliners: 0, flat: 0, limitUp: 0, limitDown: 0 });
  }
  for (const [, bars] of allBars) {
    const sorted = bars.sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < sorted.length; i++) {
      const today = sorted[i];
      const prev = sorted[i - 1];
      const pct = prev.close === 0 ? 0 : (today.close - prev.close) / prev.close * 100;
      const breadth = result.get(today.date);
      if (!breadth) continue;
      if (pct > 0) breadth.advancers++;
      else if (pct < 0) breadth.decliners++;
      else breadth.flat++;
      if (pct >= 9.8) breadth.limitUp++;
      if (pct <= -9.8) breadth.limitDown++;
    }
  }
  return result;
}

// api/lib/momentum-pullback/screener.ts
function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}
function calcMA(prices, n) {
  return prices.slice(-n).reduce((a, b) => a + b, 0) / Math.min(n, prices.length);
}
function toPctChange(now, prev) {
  return prev === 0 ? 0 : (now - prev) / prev * 100;
}
function slopeAngle(now, prev, days) {
  if (prev === 0 || days <= 0) return 0;
  const rise = (now - prev) / prev;
  return rise * 100 * 4.5;
}
function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
function isStStock(name) {
  return name.startsWith("*ST") || name.startsWith("ST") || name.startsWith("\u9000\u5E02");
}
function isLimitUpBar(bar, prevClose) {
  if (!prevClose) return false;
  return bar.close >= prevClose * 1.098 && bar.close >= bar.high * 0.999;
}
function entryLookback(cfg) {
  return cfg.entryLookbackDays ?? cfg.lookbackDays;
}
function breakoutMult(cfg) {
  return cfg.entryBreakoutMult ?? 1.001;
}
function computeEntryPrice(bar, priorLookbackHigh, cfg) {
  if (cfg.entryMode === "gapUp") {
    return bar.open > priorLookbackHigh ? bar.open : Infinity;
  }
  if (cfg.entryMode === "breakout") {
    const trigger = priorLookbackHigh * breakoutMult(cfg);
    return Math.max(bar.open, trigger);
  }
  return bar.close;
}
function scoreTrend(bars, cfg) {
  if (bars.length < 20) {
    return { score: 0, ma5: 0, ma10: 0, ma20: 0, return10d: 0, angle: 0 };
  }
  const closes = bars.map((b) => b.close);
  const ma5 = calcMA(closes, 5);
  const ma10 = calcMA(closes, 10);
  const ma20 = calcMA(closes, 20);
  const return10d = toPctChange(closes[closes.length - 1], closes[closes.length - 11]);
  const ma5Prev = calcMA(closes.slice(0, -5), 5);
  const angle = slopeAngle(ma5, ma5Prev, 5);
  let returnScore = 0;
  if (return10d >= cfg.min10DayReturn && return10d <= cfg.max10DayReturn) {
    returnScore = (return10d - cfg.min10DayReturn) / (cfg.max10DayReturn - cfg.min10DayReturn) * 100;
  } else if (return10d > cfg.max10DayReturn) {
    returnScore = Math.max(0, 100 - (return10d - cfg.max10DayReturn) * 3);
  }
  const slopeScore = Math.min(100, angle / cfg.minSlopeAngle * 100);
  const close = closes[closes.length - 1];
  let alignmentScore = 0;
  if (ma5 > ma10 && ma10 > ma20) {
    if (close > ma5) alignmentScore = 100;
    else if (close > ma10) alignmentScore = 80;
    else alignmentScore = 60;
  } else if (ma5 > ma10) {
    alignmentScore = 40;
  } else if (close > ma5) {
    alignmentScore = 20;
  }
  const recent = bars.slice(-5);
  const limitUp = recent.some((b, i) => {
    if (i === 0) return false;
    const prev = bars[bars.length - 5 + i - 1].close;
    return toPctChange(b.close, prev) >= 9.8;
  });
  const limitUpPenalty = limitUp ? 30 : 0;
  const score = clamp(returnScore * 0.35 + slopeScore * 0.35 + alignmentScore * 0.3 - limitUpPenalty, 0, 100);
  return { score, ma5, ma10, ma20, return10d, angle };
}
function scoreBreakout(bar, bars, cfg) {
  const lookbackHigh = Math.max(...bars.slice(-cfg.lookbackDays).map((b) => b.high));
  const distanceToHigh = toPctChange(bar.close, lookbackHigh);
  const ratio = cfg.minCloseToHighRatio ?? 0.999;
  const score = bar.close >= lookbackHigh * ratio ? 100 : Math.max(0, 100 + distanceToHigh * 20);
  return { score: clamp(score, 0, 100), distanceToHigh };
}
function volumeExpansionRatio(bars) {
  const vols = bars.map((b) => b.vol);
  const vol3 = avg(vols.slice(-3));
  const vol20 = avg(vols.slice(-20));
  return vol20 === 0 ? 1 : vol3 / vol20;
}
function scoreVolume(bars) {
  const ratio = volumeExpansionRatio(bars);
  const score = ratio >= 1 ? Math.min(100, (ratio - 1) * 100 + 60) : Math.max(0, ratio * 60);
  return clamp(score, 0, 100);
}
function scoreSector(industryReturns, industry) {
  if (!industry || industryReturns.size === 0) return null;
  const ret = industryReturns.get(industry);
  if (ret === void 0) return null;
  const values = Array.from(industryReturns.values()).sort((a, b) => a - b);
  const rank = values.filter((v) => v < ret).length;
  return rank / values.length * 100;
}
function computeIndustryReturns(tickerBars, industries) {
  const groups = /* @__PURE__ */ new Map();
  for (const [ticker, bars] of tickerBars) {
    const industry = industries.get(ticker);
    if (!industry || bars.length < 6) continue;
    const ret5d = toPctChange(bars[bars.length - 1].close, bars[bars.length - 6].close);
    if (!groups.has(industry)) groups.set(industry, []);
    groups.get(industry).push(ret5d);
  }
  const result = /* @__PURE__ */ new Map();
  for (const [industry, rets] of groups) {
    result.set(industry, avg(rets));
  }
  return result;
}
function passesEntryFilters(bar, bars, trend, cfg) {
  if (bars.length < cfg.lookbackDays) return false;
  const ratio = volumeExpansionRatio(bars);
  if (ratio < cfg.minVolumeExpansion) return false;
  if (trend.return10d < cfg.min10DayReturn || trend.return10d > cfg.max10DayReturn) return false;
  if (trend.score < cfg.minTrendScore) return false;
  if (cfg.entryMode === "gapUp") return true;
  const lookbackHigh = Math.max(...bars.slice(-cfg.lookbackDays).map((b) => b.high));
  if (bar.close < lookbackHigh * (cfg.minCloseToHighRatio ?? 0.999)) return false;
  if (bar.close <= bar.open) return false;
  const bodySize = (bar.close - bar.open) / bar.open * 100;
  if (bodySize < cfg.minBodySize) return false;
  return true;
}
function backtestStock(bars, cfg) {
  const isGapUp = cfg.entryMode === "gapUp";
  const sameDayExit = cfg.exitMode === "sameDay";
  const minHistory = Math.max(30, cfg.lookbackDays + 1);
  if (bars.length < minHistory) {
    return {
      totalSignals: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgReturnOpen: 0,
      avgReturnClose: 0,
      maxDrawdownOpen: 0,
      profitLossRatio: 0
    };
  }
  const signals = [];
  const maxI = sameDayExit ? bars.length : bars.length - 1;
  for (let i = cfg.lookbackDays; i < maxI; i++) {
    const last = bars[i];
    const filterIdx = isGapUp ? i - 1 : i;
    if (filterIdx < cfg.lookbackDays - 1) continue;
    const filterWindow = bars.slice(0, filterIdx + 1);
    const filterBar = bars[filterIdx];
    const trend = scoreTrend(filterWindow, cfg);
    if (!passesEntryFilters(filterBar, filterWindow, trend, cfg)) continue;
    const priorLookbackHigh = Math.max(...bars.slice(Math.max(0, i - entryLookback(cfg)), i).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    if (entryPrice > last.high) continue;
    if (sameDayExit) {
      const ret = applyIntradayStopLossTakeProfit(entryPrice, last, cfg);
      signals.push({ openRet: ret, closeRet: ret });
    } else if (cfg.exitMode === "nextOpen") {
      const next = bars[i + 1];
      const ret = toPctChange(next.open, entryPrice);
      signals.push({ openRet: ret, closeRet: ret });
    } else {
      const next = bars[i + 1];
      const openRet = toPctChange(next.open, entryPrice);
      const rawCloseRet = toPctChange(next.close, entryPrice);
      const closeRet = applyStopLossTakeProfit(openRet, rawCloseRet, cfg);
      signals.push({ openRet, closeRet });
    }
  }
  if (signals.length === 0) {
    return {
      totalSignals: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgReturnOpen: 0,
      avgReturnClose: 0,
      maxDrawdownOpen: 0,
      profitLossRatio: 0
    };
  }
  const winsOpen = signals.filter((s) => s.openRet > 0).length;
  const winsClose = signals.filter((s) => s.closeRet > 0).length;
  const avgOpen = avg(signals.map((s) => s.openRet));
  const avgClose = avg(signals.map((s) => s.closeRet));
  const maxDd = Math.min(...signals.map((s) => s.openRet));
  const positives = signals.filter((s) => s.openRet > 0).map((s) => s.openRet);
  const negatives = signals.filter((s) => s.openRet <= 0).map((s) => s.openRet);
  const plRatio = negatives.length === 0 || avg(negatives) === 0 ? 999 : avg(positives) / Math.abs(avg(negatives));
  return {
    totalSignals: signals.length,
    winRateOpen: winsOpen / signals.length * 100,
    winRateClose: winsClose / signals.length * 100,
    avgReturnOpen: avgOpen,
    avgReturnClose: avgClose,
    maxDrawdownOpen: maxDd,
    profitLossRatio: plRatio
  };
}
function screenCandidates(tickerBars, names, industries, cfg, breadth) {
  if (breadth) {
    if (cfg.maxAdvancers !== void 0 && breadth.advancers > cfg.maxAdvancers) {
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
    if (cfg.maxLimitUp !== void 0 && breadth.limitUp > cfg.maxLimitUp) {
      return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
    }
    if (cfg.minMarketAdvancerRatio !== void 0) {
      const total = breadth.advancers + breadth.decliners + breadth.flat;
      if (total > 0 && breadth.advancers / total < cfg.minMarketAdvancerRatio) {
        return { tradeDate: cfg.tradeDate, totalScreened: 0, avgScore: 0, candidates: [] };
      }
    }
  }
  const industryReturns = computeIndustryReturns(tickerBars, industries);
  const scored = [];
  const isGapUp = cfg.entryMode === "gapUp";
  for (const [ticker, bars] of tickerBars) {
    if (bars.length < cfg.lookbackDays) continue;
    const last = bars[bars.length - 1];
    const name = names.get(ticker) || "";
    if (cfg.excludeSt && isStStock(name)) continue;
    if (cfg.minPrice !== void 0 && last.close < cfg.minPrice) continue;
    const prevClose = bars[bars.length - 2]?.close;
    if (cfg.excludeLimitUp && isLimitUpBar(last, prevClose)) continue;
    const filterBar = isGapUp ? bars[bars.length - 2] : last;
    const filterBars = isGapUp ? bars.slice(0, -1) : bars;
    if (!filterBar) continue;
    if (filterBars.length < 11) continue;
    const return10d = toPctChange(filterBar.close, filterBars[filterBars.length - 11].close);
    if (return10d < cfg.min10DayReturn || return10d > cfg.max10DayReturn) continue;
    const trend = scoreTrend(filterBars, cfg);
    if (trend.score < cfg.minTrendScore) continue;
    if (!passesEntryFilters(filterBar, filterBars, trend, cfg)) continue;
    const breakout = scoreBreakout(filterBar, filterBars, cfg);
    const volScore = scoreVolume(filterBars);
    const sectorScore = scoreSector(industryReturns, industries.get(ticker) || "");
    const subScores = {
      trend: Math.round(trend.score),
      breakout: Math.round(breakout.score),
      volume: Math.round(volScore),
      sector: sectorScore === null ? null : Math.round(sectorScore)
    };
    const hasSector = subScores.sector !== null;
    const activeWeights = hasSector ? cfg.weights : {
      trend: cfg.weights.trend + cfg.weights.sector * (cfg.weights.trend / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
      breakout: cfg.weights.breakout + cfg.weights.sector * (cfg.weights.breakout / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
      volume: cfg.weights.volume + cfg.weights.sector * (cfg.weights.volume / (cfg.weights.trend + cfg.weights.breakout + cfg.weights.volume)),
      sector: 0
    };
    const totalScore = subScores.trend * activeWeights.trend + subScores.breakout * activeWeights.breakout + subScores.volume * activeWeights.volume + (subScores.sector ?? 0) * activeWeights.sector;
    if (cfg.minTotalScore !== void 0 && totalScore < cfg.minTotalScore) continue;
    if (cfg.minIndustryRankPct !== void 0 && (sectorScore === null || sectorScore < cfg.minIndustryRankPct)) continue;
    const bodySize = (last.close - last.open) / last.open * 100;
    const backtest = backtestStock(bars, cfg);
    const priorLookbackHigh = Math.max(...bars.slice(-entryLookback(cfg) - 1, -1).map((b) => b.high));
    const entryPrice = computeEntryPrice(last, priorLookbackHigh, cfg);
    if (entryPrice > last.high) continue;
    scored.push({
      ticker,
      name: names.get(ticker) || ticker,
      industry: industries.get(ticker) || "-",
      close: last.close,
      entryPrice,
      ma5: trend.ma5,
      ma10: trend.ma10,
      ma20: trend.ma20,
      return10d: Number(trend.return10d.toFixed(2)),
      distanceToHigh: Number(breakout.distanceToHigh.toFixed(2)),
      bodySize: Number(bodySize.toFixed(2)),
      volumeExpansion: Number(volumeExpansionRatio(bars).toFixed(2)),
      scores: subScores,
      totalScore: Number(totalScore.toFixed(2)),
      backtest
    });
  }
  scored.sort((a, b) => b.totalScore - a.totalScore);
  const candidates = scored.slice(0, cfg.topCount);
  const avgScore = candidates.length ? avg(candidates.map((c) => c.totalScore)) : 0;
  return {
    tradeDate: cfg.tradeDate,
    totalScreened: scored.length,
    avgScore: Number(avgScore.toFixed(2)),
    candidates
  };
}
function segmentStats(signals) {
  if (signals.length === 0) {
    return {
      count: 0,
      winRateOpen: 0,
      winRateClose: 0,
      avgOpenReturn: 0,
      avgCloseReturn: 0,
      maxDrawdownOpen: 0
    };
  }
  const winsOpen = signals.filter((s) => s.openReturn > 0).length;
  const winsClose = signals.filter((s) => s.closeReturn > 0).length;
  return {
    count: signals.length,
    winRateOpen: winsOpen / signals.length * 100,
    winRateClose: winsClose / signals.length * 100,
    avgOpenReturn: avg(signals.map((s) => s.openReturn)),
    avgCloseReturn: avg(signals.map((s) => s.closeReturn)),
    maxDrawdownOpen: Math.min(...signals.map((s) => s.openReturn))
  };
}
function bucketBy(signals, getter, edges) {
  const result = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const subset = signals.filter((s) => {
      const v = getter(s);
      return v >= lo && v < hi;
    });
    result.push({ range: `[${lo},${hi})`, stats: segmentStats(subset) });
  }
  return result;
}
function applyStopLossTakeProfit(openReturn, rawCloseReturn, cfg) {
  if (openReturn <= cfg.stopLossPct) return openReturn;
  if (cfg.takeProfitPct > 0 && rawCloseReturn >= cfg.takeProfitPct) return cfg.takeProfitPct;
  return rawCloseReturn;
}
function applyIntradayStopLossTakeProfit(entryPrice, bar, cfg) {
  const stopPrice = entryPrice * (1 + cfg.stopLossPct / 100);
  if (bar.low <= stopPrice) {
    return toPctChange(stopPrice, entryPrice);
  }
  if (cfg.takeProfitPct > 0) {
    const tpPrice = entryPrice * (1 + cfg.takeProfitPct / 100);
    if (bar.high >= tpPrice) {
      return toPctChange(tpPrice, entryPrice);
    }
  }
  return toPctChange(bar.close, entryPrice);
}
function runWalkForward(allBars, names, industries, cfg, tradeDates) {
  const breadthMap = computeMarketBreadth(allBars, tradeDates);
  const dateIndexMap = /* @__PURE__ */ new Map();
  for (const [ticker, bars] of allBars) {
    const map = /* @__PURE__ */ new Map();
    for (let i = 0; i < bars.length; i++) {
      map.set(bars[i].date, i);
    }
    dateIndexMap.set(ticker, map);
  }
  const signals = [];
  const sameDayExit = cfg.exitMode === "sameDay";
  const dateLoopEnd = sameDayExit ? tradeDates.length : tradeDates.length - 1;
  for (let di = 0; di < dateLoopEnd; di++) {
    const date = tradeDates[di];
    const exitDate = sameDayExit ? date : tradeDates[di + 1];
    cfg.tradeDate = date;
    const tickerBars = /* @__PURE__ */ new Map();
    for (const [ticker, bars] of allBars) {
      const idxMap = dateIndexMap.get(ticker);
      if (!idxMap) continue;
      const idx = idxMap.get(date);
      if (idx === void 0) continue;
      tickerBars.set(ticker, bars.slice(0, idx + 1));
    }
    const breadth = breadthMap.get(date);
    const result = screenCandidates(tickerBars, names, industries, cfg, breadth);
    for (const c of result.candidates) {
      const tickerBarsAll = allBars.get(c.ticker);
      const idxMap = dateIndexMap.get(c.ticker);
      if (!tickerBarsAll || !idxMap) continue;
      const idx = idxMap.get(date);
      const exitIdx = idxMap.get(exitDate);
      if (idx === void 0 || exitIdx === void 0) continue;
      const tBar = tickerBarsAll[idx];
      const nextBar = tickerBarsAll[exitIdx];
      const priorLookbackHigh = Math.max(
        ...tickerBarsAll.slice(Math.max(0, idx - entryLookback(cfg)), idx).map((b) => b.high)
      );
      const entryPrice = computeEntryPrice(tBar, priorLookbackHigh, cfg);
      if (entryPrice > tBar.high) continue;
      let openReturn;
      let closeReturn;
      let nextOpen = nextBar.open;
      let nextClose = nextBar.close;
      if (sameDayExit) {
        const ret = applyIntradayStopLossTakeProfit(entryPrice, tBar, cfg);
        openReturn = ret;
        closeReturn = ret;
        nextOpen = tBar.open;
        nextClose = tBar.close;
      } else if (cfg.exitMode === "nextOpen") {
        openReturn = toPctChange(nextBar.open, entryPrice);
        closeReturn = openReturn;
      } else {
        openReturn = toPctChange(nextBar.open, entryPrice);
        const rawCloseReturn = toPctChange(nextBar.close, entryPrice);
        closeReturn = applyStopLossTakeProfit(openReturn, rawCloseReturn, cfg);
      }
      signals.push({
        date,
        exitDate,
        ticker: c.ticker,
        name: c.name,
        industry: c.industry,
        close: c.close,
        nextOpen,
        nextClose,
        return10d: c.return10d,
        distanceToHigh: c.distanceToHigh,
        bodySize: c.bodySize,
        volumeExpansion: c.volumeExpansion,
        scores: c.scores,
        totalScore: c.totalScore,
        entryPrice,
        openReturn,
        closeReturn,
        breadth: breadthMap.get(date) || { advancers: 0, decliners: 0, flat: 0, limitUp: 0, limitDown: 0 }
      });
    }
  }
  return {
    params: cfg,
    totalSignals: signals.length,
    overall: segmentStats(signals),
    byScoreRange: bucketBy(signals, (s) => s.totalScore, [0, 50, 60, 70, 80, 100]),
    byTrendScore: bucketBy(signals, (s) => s.scores.trend, [0, 50, 60, 70, 80, 100]),
    byBreakoutScore: bucketBy(signals, (s) => s.scores.breakout, [0, 50, 60, 70, 80, 100]),
    byDistanceToHigh: bucketBy(signals, (s) => Math.abs(s.distanceToHigh), [0, 0.1, 0.5, 1, 2, 5, 100]),
    byReturn10d: bucketBy(signals, (s) => s.return10d, [0, 15, 25, 35, 50, 200]),
    signals
  };
}

// scripts/find-practical-best.ts
var CACHE_DIR2 = path.resolve(".cache/tushare/market");
function readStockBasicMaps() {
  const raw = JSON.parse(fs.readFileSync(".cache/stock_basic.json", "utf-8"));
  const names = /* @__PURE__ */ new Map();
  const industries = /* @__PURE__ */ new Map();
  for (const [ticker, name] of raw.names || []) names.set(String(ticker), String(name));
  for (const [ticker, industry] of raw.industries || []) industries.set(String(ticker), String(industry));
  return { names, industries };
}
function getCachedTradeDates(startDate, endDate) {
  return fs.readdirSync(CACHE_DIR2).filter((f) => f.endsWith(".json")).map((f) => f.replace(".json", "")).filter((d) => d >= startDate && d <= endDate).sort();
}
function avg2(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}
function isLimitUpBar2(bar, prevClose) {
  if (!prevClose) return false;
  return bar.close >= prevClose * 1.098 && bar.close >= bar.high * 0.999;
}
function stats(returns) {
  if (returns.length === 0) return { count: 0, winRate: 0, avg: 0, median: 0, max: 0, min: 0, pf: 0 };
  const sorted = [...returns].sort((a, b) => a - b);
  const wins = returns.filter((r) => r > 0);
  const positives = wins.reduce((a, b) => a + b, 0);
  const negatives = returns.filter((r) => r <= 0).reduce((a, b) => a + b, 0);
  return {
    count: returns.length,
    winRate: wins.length / returns.length * 100,
    avg: avg2(returns),
    median: sorted[Math.floor(sorted.length / 2)],
    max: sorted[sorted.length - 1],
    min: sorted[0],
    pf: negatives === 0 ? 999 : positives / Math.abs(negatives)
  };
}
function dailyStats(signals, tradeDates) {
  const counts = /* @__PURE__ */ new Map();
  for (const s of signals) counts.set(s.date, (counts.get(s.date) || 0) + 1);
  const daily = tradeDates.map((d) => counts.get(d) || 0);
  const active = daily.filter((c) => c > 0);
  return {
    avgPerTradeDay: avg2(daily),
    avgPerSignalDay: active.length ? avg2(active) : 0,
    activeDays: active.length,
    totalTradeDays: daily.length,
    maxDaily: daily.length ? Math.max(...daily) : 0
  };
}
async function main() {
  const loadStart = "20260101";
  const reportStart = process.argv[2] || "20260203";
  const reportEnd = process.argv[3] || "20260630";
  const tradeDates = getCachedTradeDates(loadStart, reportEnd);
  const marketBars = await fetchMarketDailyHistory(tradeDates, 5);
  const { names, industries } = readStockBasicMaps();
  const cfg = {
    tradeDate: tradeDates[0],
    universeSize: 300,
    topCount: 10,
    minSlopeAngle: 40,
    lookbackDays: 20,
    minVolumeExpansion: 1.2,
    minBodySize: 2,
    min10DayReturn: 18,
    max10DayReturn: 80,
    minTrendScore: 60,
    stopLossPct: -5,
    takeProfitPct: 0,
    weights: { trend: 0.4, breakout: 0.3, volume: 0.2, sector: 0.1 },
    backtestDays: 240,
    entryMode: "breakout",
    entryLookbackDays: 20,
    entryBreakoutMult: 1.001,
    excludeSt: true,
    minPrice: 5,
    excludeLimitUp: false,
    exitMode: "nextOpen",
    minCloseToHighRatio: 0.999
  };
  const result = runWalkForward(marketBars, names, industries, cfg, tradeDates);
  const signals = result.signals.filter((s) => s.date >= reportStart && s.date <= reportEnd);
  const allTradeDates = tradeDates.filter((d) => d >= reportStart && d <= reportEnd);
  const enriched = signals.map((s) => {
    const bars = marketBars.get(s.ticker);
    const idx = bars.findIndex((b) => b.date === s.date);
    const bar = bars[idx];
    const prevClose = bars[idx - 1]?.close ?? 0;
    const isLimitUp = isLimitUpBar2(bar, prevClose);
    const entryGapPct = (s.entryPrice - bar.open) / bar.open * 100;
    const amount = bar.amount * 1e3;
    return { s, bar, isLimitUp, entryGapPct, amount };
  });
  const filters = [
    { name: "A. \u539F\u59CB\u5168\u90E8\u4FE1\u53F7", fn: () => true },
    { name: "B. \u6392\u9664\u6DA8\u505C", fn: (r) => !r.isLimitUp },
    { name: "C. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22645%", fn: (r) => !r.isLimitUp && r.entryGapPct <= 5 },
    { name: "D. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22643%", fn: (r) => !r.isLimitUp && r.entryGapPct <= 3 },
    { name: "E. \u6392\u9664\u6DA8\u505C + \u6210\u4EA4\u989D\u22651\u4EBF", fn: (r) => !r.isLimitUp && r.amount >= 1e8 },
    { name: "F. \u6392\u9664\u6DA8\u505C + \u6210\u4EA4\u989D\u22655\u4EBF", fn: (r) => !r.isLimitUp && r.amount >= 5e8 },
    { name: "G. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22645% + \u6210\u4EA4\u989D\u22651\u4EBF", fn: (r) => !r.isLimitUp && r.entryGapPct <= 5 && r.amount >= 1e8 },
    { name: "H. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22643% + \u6210\u4EA4\u989D\u22651\u4EBF", fn: (r) => !r.isLimitUp && r.entryGapPct <= 3 && r.amount >= 1e8 },
    { name: "I. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22645% + \u6210\u4EA4\u989D\u22655\u4EBF", fn: (r) => !r.isLimitUp && r.entryGapPct <= 5 && r.amount >= 5e8 },
    { name: "J. \u6392\u9664\u6DA8\u505C + \u8DF3\u7A7A\u22643% + \u6210\u4EA4\u989D\u22655\u4EBF", fn: (r) => !r.isLimitUp && r.entryGapPct <= 3 && r.amount >= 5e8 },
    { name: "K. \u8DF3\u7A7A\u22645% + \u6210\u4EA4\u989D\u22651\u4EBF", fn: (r) => r.entryGapPct <= 5 && r.amount >= 1e8 },
    { name: "L. \u8DF3\u7A7A\u22643% + \u6210\u4EA4\u989D\u22651\u4EBF", fn: (r) => r.entryGapPct <= 3 && r.amount >= 1e8 },
    { name: "M. \u8DF3\u7A7A\u22645% + \u6210\u4EA4\u989D\u22655\u4EBF", fn: (r) => r.entryGapPct <= 5 && r.amount >= 5e8 },
    { name: "N. \u8DF3\u7A7A\u22643% + \u6210\u4EA4\u989D\u22655\u4EBF", fn: (r) => r.entryGapPct <= 3 && r.amount >= 5e8 }
  ];
  const rows = filters.map(({ name, fn }) => {
    const subset = enriched.filter(fn).map((r) => r.s);
    const st = stats(subset.map((s) => s.openReturn));
    const ds = dailyStats(subset, allTradeDates);
    const score = st.avg * (st.winRate / 100) * Math.min(1, ds.avgPerTradeDay / 0.5);
    return { name, ...st, ...ds, score };
  });
  console.log("\n===== \u5B9E\u64CD\u6027\u65B9\u6848\u5BF9\u6BD4 =====");
  console.table(rows);
  console.log("\n===== \u7EFC\u5408\u8BC4\u5206\u6700\u9AD8\u7684\u5B9E\u64CD\u65B9\u6848 =====");
  const best = [...rows].sort((a, b) => b.score - a.score)[0];
  console.log(best.name);
  console.log(`\u4FE1\u53F7\u6570 ${best.count}\uFF0C\u6709\u4FE1\u53F7\u65E5 ${best.activeDays} \u5929\uFF0C\u5E73\u5747\u6BCF\u5929 ${best.avgPerTradeDay.toFixed(2)} \u6761`);
  console.log(`\u80DC\u7387 ${best.winRate.toFixed(1)}%\uFF0C\u5E73\u5747\u6536\u76CA ${best.avg.toFixed(2)}%\uFF0C\u4E2D\u4F4D\u6570 ${best.median.toFixed(2)}%\uFF0C\u76C8\u4E8F\u6BD4 ${best.pf.toFixed(2)}`);
  const bestFilter = filters.find((f) => f.name === best.name);
  const bestSubset = enriched.filter(bestFilter.fn).map((r) => r.s);
  const sorted = bestSubset.sort((a, b) => b.openReturn - a.openReturn);
  console.log("\n\u8BE5\u65B9\u6848\u6536\u76CA\u524D5:");
  sorted.slice(0, 5).forEach((s) => console.log(s.date, s.ticker, s.name, s.openReturn.toFixed(2), s.entryPrice.toFixed(2)));
  console.log("\u8BE5\u65B9\u6848\u4E8F\u635F\u524D5:");
  sorted.slice(-5).forEach((s) => console.log(s.date, s.ticker, s.name, s.openReturn.toFixed(2), s.entryPrice.toFixed(2)));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
