// Generated from research/initramfs.json — exact bytes, mode and SHA-256 prefix from the archive.
export const INITRAMFS_FILES = [
  {
    "name": "bin/about",
    "bytes": 104,
    "mode": "755",
    "sha": "7ec669533eb7",
    "role": "wget 拉取 humans.txt，展示作者与站点信息"
  },
  {
    "name": "bin/blog",
    "bytes": 1288,
    "mode": "755",
    "sha": "53163e40bcd9",
    "role": "彩色帮助与命令总览；/init 启动时调用，也就是开机横幅"
  },
  {
    "name": "bin/busybox",
    "bytes": 1230518,
    "mode": "755",
    "sha": "f772c3523564",
    "role": "WASM 用户态核心：BusyBox v1.38.0.git，378 个 applet，由 --install -s 现场建软链"
  },
  {
    "name": "bin/cls",
    "bytes": 34,
    "mode": "755",
    "sha": "5613583cf6ae",
    "role": "清屏小命令：exec busybox clear"
  },
  {
    "name": "bin/comment",
    "bytes": 2530,
    "mode": "755",
    "sha": "fcec64924ecd",
    "role": "按文章序号查 Gitalk Issue 与评论；内嵌 Basic 凭据（应轮换）"
  },
  {
    "name": "bin/connector",
    "bytes": 2955,
    "mode": "755",
    "sha": "34115e6b8f86",
    "role": "P2P 握手壳脚本：解析 token / P2P_LOCAL_IP，经 jsexec 调 WebRTC 桥并重配 eth0"
  },
  {
    "name": "bin/curl",
    "bytes": 1148,
    "mode": "755",
    "sha": "c6df7ab3ef60",
    "role": "wget 翻译层：-s/-v/-o/-I/-A/-H/-d 等参数映射，遇 URL 即 exec wget"
  },
  {
    "name": "bin/fetch_articles",
    "bytes": 547,
    "mode": "755",
    "sha": "c9e98954cfbd",
    "role": "用 jsexec 在宿主 fetch(search.json)，格式化为 /tmp/articles 缓存"
  },
  {
    "name": "bin/jsexec",
    "bytes": 546,
    "mode": "755",
    "sha": "8d0c9e1ff3de",
    "role": "把 stdin 的 JS POST 到 10.0.2.2:20728，在宿主页面执行并输出结果"
  },
  {
    "name": "bin/l",
    "bytes": 40,
    "mode": "755",
    "sha": "a88b918fe99c",
    "role": "ls -CF：按列彩色显示"
  },
  {
    "name": "bin/la",
    "bytes": 40,
    "mode": "755",
    "sha": "b018325c6be9",
    "role": "ls -la：含隐藏项的长列表"
  },
  {
    "name": "bin/list",
    "bytes": 1079,
    "mode": "755",
    "sha": "c26fed3a5efa",
    "role": "文章分页列表：10 篇/页、ANSI 配色，读取 /tmp/articles"
  },
  {
    "name": "bin/ll",
    "bytes": 39,
    "mode": "755",
    "sha": "8f66dd98e82f",
    "role": "ls -l：长列表"
  },
  {
    "name": "bin/mdhl",
    "bytes": 9196,
    "mode": "755",
    "sha": "48c78aa8b0f4",
    "role": "9,196 B 纯 AWK Markdown 高亮器：占位符 + 栈式还原 + OSC 8 链接"
  },
  {
    "name": "bin/mount_host",
    "bytes": 327,
    "mode": "755",
    "sha": "e656e5f36148",
    "role": "jsexec 调 window.mountHostFolder()，再 mount -t virtiofs hostfs /mnt/host"
  },
  {
    "name": "bin/open",
    "bytes": 946,
    "mode": "755",
    "sha": "622639fdbca1",
    "role": "jsexec 调 window.open，在浏览器新标签打开文章"
  },
  {
    "name": "bin/p",
    "bytes": 36,
    "mode": "755",
    "sha": "becf8ee211b3",
    "role": "ps 别名：exec busybox ps"
  },
  {
    "name": "bin/show",
    "bytes": 965,
    "mode": "755",
    "sha": "0582a12e1271",
    "role": "拼 raw.githubusercontent Markdown 地址，wget 管道给 mdhl 上色"
  },
  {
    "name": "bin/umount_host",
    "bytes": 300,
    "mode": "755",
    "sha": "59dd3b8f0f88",
    "role": "umount /mnt/host，再经 jsexec 调 window.unmountHostFolder()"
  },
  {
    "name": "etc/group",
    "bytes": 14,
    "mode": "644",
    "sha": "244f0718ee2a",
    "role": "root:x:0:root"
  },
  {
    "name": "etc/hosts",
    "bytes": 20,
    "mode": "644",
    "sha": "02c82a9ffce4",
    "role": "127.0.0.1 localhost"
  },
  {
    "name": "etc/passwd",
    "bytes": 30,
    "mode": "644",
    "sha": "79492b90d473",
    "role": "root:x:0:0:root:/root:/bin/sh"
  },
  {
    "name": "init",
    "bytes": 888,
    "mode": "755",
    "sha": "dfd6c834901c",
    "role": "PID 1 启动脚本：装 applet 链接、挂伪文件系统、配网、依次启动 blog / httpd / 交互 shell"
  },
  {
    "name": "var/www/html/cgi-bin/status.cgi",
    "bytes": 3538,
    "mode": "755",
    "sha": "75f7077d9655",
    "role": "POSIX sh CGI：读 /proc、/sys、uname 与 ip，输出系统/内存/负载/网络 JSON"
  },
  {
    "name": "var/www/html/index.html",
    "bytes": 11877,
    "mode": "644",
    "sha": "7cd5d88bfd9e",
    "role": "状态监控前端：内联 CSS/JS，每 5000 ms 轮询 cgi-bin/status.cgi 并渲染"
  }
];
