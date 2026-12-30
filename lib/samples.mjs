export const SAMPLES = [
  {
    id: "nginx-502",
    label: "nginx 502 Bad Gateway",
    input: `2026-12-28 03:12:04 ERROR 502 GET /checkout 0.001s upstream: "http://127.0.0.1:8080/checkout" — connect() failed (111: Connection refused) while connecting to upstream, client: 203.0.113.44, server: reaksmeykem.dev
2026-12-28 03:12:04 ERROR 502 GET / 0.000s upstream: "http://127.0.0.1:8080/" — connect() failed (111: Connection refused) while connecting to upstream
2026-12-28 03:12:09 ERROR 502 GET /pricing 0.000s upstream: "http://127.0.0.1:8080/pricing" — connect() failed (111: Connection refused)
2026-12-28 03:12:15 ERROR 502 POST /api/lead 0.001s upstream: "http://127.0.0.1:8080/api/lead" — connect() failed (111: Connection refused)
Alert: https://reaksmeykem.dev returned HTTP 502 for 6 minutes (checked every 60s from 3 regions)`,
    context: "Ubuntu 24.04, nginx reverse proxy on 443 -> backend Node.js app on 127.0.0.1:8080, managed by pm2 under user reaksmeykem, MySQL on 127.0.0.1:3306. The site was working yesterday.",
  },
  {
    id: "fail2ban-lockout",
    label: "Can't SSH in (fail2ban)",
    input: `Dec 28 04:10:38 racknerd sshd[1234]: Failed password for root from 203.0.113.77 port 55112 ssh2
Dec 28 04:10:41 racknerd sshd[1236]: Failed password for root from 203.0.113.77 port 55144 ssh2
Dec 28 04:10:44 racknerd sshd[1238]: Failed password for root from 203.0.113.77 port 55190 ssh2
Dec 28 04:10:47 racknerd sshd[1240]: Failed password for root from 203.0.113.77 port 55210 ssh2
Dec 28 04:10:50 racknerd sshd[1242]: Failed password for root from 203.0.113.77 port 55233 ssh2
Dec 28 04:10:51 racknerd fail2ban.log: NOTICE [sshd] Ban 203.0.113.77
My question: since 4:11 I can't connect with ssh root@198.51.100.10 — it just times out. I know the password is right. I'm on the same Wi-Fi as yesterday.`,
    context: "Ubuntu 24.04, SSH on port 22, fail2ban with sshd jail, I connect from my home internet connection.",
  },
  {
    id: "disk-full",
    label: "Disk full",
    input: `$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda1        24G   24G     0 100% /

$ tail -3 /var/log/nginx/error.log
2026/12/28 02:59:10 [crit] 1094#1094: *8821 open() "/var/lib/nginx/body/0000000123" failed (28: No space left on device), client: 203.0.113.9, server: reaksmeykem.dev
2026/12/28 02:59:44 [emerg] 1094#1094: write() "/var/log/nginx/access.log" failed (28: No space left on device)

$ journalctl --disk-usage
Archived and active journals take up 3.1G in the file system.

$ du -sh /var/log /var/log/journal /root/.cache 2>/dev/null
3.4G	/var/log
2.9G	/var/log/journal
611M	/root/.cache

Alert: MySQL returned "Error 28: No space left on device" and the website is returning 500.`,
    context: "Ubuntu 24.04 server, 24 GB root disk, nginx + MySQL + PHP-FPM + a Node.js app. Systemd-journald logs are stored persistently.",
  },
  {
    id: "crash-loop",
    label: "Service crash loop",
    input: `$ systemctl status myapp --no-pager
● myapp.service - MyApp API
     Loaded: loaded (/etc/systemd/system/myapp.service; enabled; preset: enabled)
     Active: activating (auto-restart) (Result: exit-code) since Mon 2026-12-28 05:01:12 UTC; 2s ago
    Process: 8821 ExecStart=/usr/bin/node /srv/myapp/server.js (code=exited, status=1/FAILURE)
   Main PID: 8821 (code=exited, status=1/FAILURE)

$ journalctl -u myapp -n 12 --no-pager
Dec 28 05:01:10 myapp[8819]: ServerOps myapp starting...
Dec 28 05:01:10 myapp[8819]: Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
Dec 28 05:01:10 myapp[8819]:     at Server.setupListenHandle [as _listen2] (node:net:1913:16)
Dec 28 05:01:10 myapp[8819]:     at listenInCluster (node:net:1952:12)
Dec 28 05:01:10 myapp[8819]:     at Server.listen (node:net:491:7)
Dec 28 05:01:10 myapp[8819]:     at file:///srv/myapp/server.js:42:8
Dec 28 05:01:10 systemd[1]: myapp.service: Main process exited, code=exited, status=1/FAILURE
Dec 28 05:01:10 systemd[1]: myapp.service: Scheduled restart job, restart counter is at 184.
Dec 28 05:01:12 myapp[8821]: ServerOps myapp starting...
Dec 28 05:01:12 myapp[8821]: Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
Dec 28 05:01:12 systemd[1]: myapp.service: Main process exited, code=exited, status=1/FAILURE`,
    context: "Ubuntu 24.04, systemd unit myapp.service runs Node.js on 127.0.0.1:3000. A developer also started the app manually earlier to test something.",
  },
];
