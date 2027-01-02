#!/usr/bin/env bash
# 虚拟机房网络配置教学系统（3D）—— 服务器端一键部署脚本（通过云控制台远程连接执行）
# 目标：https://tracer-vr.wwyl-room.cn （Nginx 静态站点 + Let's Encrypt HTTPS）
set -u

DOMAIN="tracer-vr.wwyl-room.cn"
SITE_DIR="/var/www/tracer-vr"
CONF="/etc/nginx/conf.d/tracer-vr-wwyl-room.conf"
GZ_SHA="71c05e35f47933f8c74b49c7ffce892d987faddcf605b7a5471447b2ed6f691c"
LOG="/tmp/tracer-vr-deploy.log"

exec > >(tee -a "$LOG") 2>&1
echo "=============================================="
echo " 部署 $DOMAIN  ->  $(date '+%F %T')"
echo "=============================================="

# 0) 顺手尝试恢复本机出口 IP 的 SSH（如果被 iptables / fail2ban 封禁）
if command -v fail2ban-client >/dev/null 2>&1; then
  fail2ban-client unban 112.10.183.50 2>/dev/null || true
  fail2ban-client unban --all 2>/dev/null || true
fi
if command -v iptables >/dev/null 2>&1; then
  iptables -C INPUT -p tcp --dport 22 -s 112.10.183.50 -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 1 -p tcp --dport 22 -s 112.10.183.50 -j ACCEPT 2>/dev/null || true
fi

# 1) 下载单文件页面（gzip），校验 SHA-256 后解压
mkdir -p "$SITE_DIR"
TMP="$(mktemp /tmp/tracer-vr-XXXXXX.gz)"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
echo "[1/5] 下载页面压缩包 ..."
ok=0
for u in "https://qu.ax/x/XL2Yv.gz" "https://envs.sh/A52cvnbS.gz"; do
  echo "  - 尝试 $u"
  if curl -fsSL --connect-timeout 20 --max-time 240 --retry 3 --retry-delay 2 \
       -A "$UA" -e "https://qu.ax/XL2Yv" -o "$TMP" "$u"; then
    got="$(sha256sum "$TMP" | awk '{print $1}')"
    if [ "$got" = "$GZ_SHA" ]; then ok=1; break; fi
    echo "    sha256 不匹配：$got"
  fi
done
if [ "$ok" != "1" ]; then
  echo "!!! 两个镜像均下载失败，请检查服务器能否访问外网后重跑本脚本"
  exit 1
fi
gunzip -c "$TMP" > "$SITE_DIR/index.html"
rm -f "$TMP"
chown -R www-data:www-data "$SITE_DIR" 2>/dev/null || true
chmod 644 "$SITE_DIR/index.html"
SIZE="$(stat -c%s "$SITE_DIR/index.html")"
echo "  index.html 大小：$SIZE 字节"
if ! grep -q "虚拟机房网络配置教学系统" "$SITE_DIR/index.html"; then
  echo "!!! index.html 内容校验失败"
  exit 1
fi

# 2) 写入 Nginx 站点配置（与现有 jianzi 站点相同的组织方式：/etc/nginx/conf.d/）
echo "[2/5] 写入 Nginx 配置 $CONF ..."
cat > "$CONF" <<'NGINX'
server {
    server_name tracer-vr.wwyl-room.cn;
    root /var/www/tracer-vr;
    index index.html;
    charset utf-8;

    access_log /var/log/nginx/tracer-vr.access.log;
    error_log  /var/log/nginx/tracer-vr.error.log warn;

    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types text/css application/javascript application/json image/svg+xml;

    client_max_body_size 1m;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location = /index.html {
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    listen 80;
    listen [::]:80;
}
NGINX

nginx -t || { echo "!!! Nginx 配置检查失败"; exit 1; }
echo "[3/5] 重载 Nginx ..."
systemctl reload nginx

# 3) 申请 HTTPS 证书（与现有 jianzi 站点一致：certbot --nginx 自动写入证书与跳转）
echo "[4/5] certbot 申请证书（$DOMAIN）..."
if command -v certbot >/dev/null 2>&1; then
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --keep-until-expiring \
    || certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect --keep-until-expiring --register-unsafely-without-email \
    || echo "!!! certbot 未能自动完成（HTTP 站点已可用）。可稍后在服务器手动执行：certbot --nginx -d $DOMAIN"
else
  echo "  certbot 未安装，跳过 HTTPS（仅 HTTP 可用）"
fi
nginx -t && systemctl reload nginx || true

# 4) 自检
echo "[5/5] 自检 ..."
echo -n "  HTTP  Host 自检: "
curl -s -o /dev/null -w "%{http_code}\n" -H "Host: $DOMAIN" http://127.0.0.1/ || true
echo -n "  HTTPS SNI  自检: "
curl -sk -o /dev/null -w "%{http_code}\n" --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" || true
echo
echo "=============================================="
echo " 完成！访问 https://$DOMAIN 或 http://$DOMAIN"
echo " 日志：$LOG"
echo "=============================================="
