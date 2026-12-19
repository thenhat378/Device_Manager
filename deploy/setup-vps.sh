#!/usr/bin/env bash
set -euo pipefail

VPS_IP="${VPS_IP:-103.101.160.175}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NGINX_SITE="/etc/nginx/sites-available/due-app"

echo "=== [1/6] Kiem tra quyen & cap nhat goi co ban ==="
if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

$SUDO apt-get update -y
$SUDO apt-get install -y curl git nginx ca-certificates gnupg openssl

echo "=== [2/6] Cai dat Node.js 20 LTS & PM2 ==="
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | $SUDO -E bash -
  $SUDO apt-get install -y nodejs
fi
echo "Node version: $(node -v)"

if ! command -v pm2 >/dev/null 2>&1; then
  $SUDO npm install -g pm2
fi

echo "=== [3/6] Cau hinh file .env ==="
cd "$APP_DIR"
if [ ! -f .env ]; then
  cp .env.example .env
  RANDOM_SECRET="$(openssl rand -hex 32)"
  sed -i "s|^AUTH_SESSION_SECRET=.*|AUTH_SESSION_SECRET=${RANDOM_SECRET}|" .env
  sed -i "s|^APP_PUBLIC_URL=.*|APP_PUBLIC_URL=http://${VPS_IP}|" .env
  echo "Da tao .env tu .env.example (da tu sinh AUTH_SESSION_SECRET)."
else
  echo "File .env da ton tai, giu nguyen cau hinh cu."
fi

echo "=== [4/6] Cai thu vien & build production ==="
npm install
npm run build

echo "=== [5/6] Khoi dong ung dung bang PM2 ==="
pm2 startOrRestart "$APP_DIR/deploy/ecosystem.config.cjs" --update-env
pm2 save
if [ -n "$SUDO" ]; then
  pm2 startup systemd -u "$USER" --hp "$HOME" || true
else
  pm2 startup systemd || true
fi

echo "=== [6/6] Cau hinh Nginx & mo tuong lua ==="
$SUDO cp "$APP_DIR/deploy/nginx.conf" "$NGINX_SITE"
$SUDO sed -i "s|103\.101\.160\.175|${VPS_IP}|g" "$NGINX_SITE"
$SUDO ln -sf "$NGINX_SITE" /etc/nginx/sites-enabled/due-app
if [ -L /etc/nginx/sites-enabled/default ]; then
  $SUDO rm -f /etc/nginx/sites-enabled/default
fi
$SUDO nginx -t
$SUDO systemctl enable nginx
$SUDO systemctl reload nginx

if command -v ufw >/dev/null 2>&1 && $SUDO ufw status | grep -q "Status: active"; then
  $SUDO ufw allow OpenSSH >/dev/null 2>&1 || true
  $SUDO ufw allow 80/tcp >/dev/null 2>&1 || true
  $SUDO ufw allow 443/tcp >/dev/null 2>&1 || true
fi

echo ""
echo "=========================================================="
echo "HOAN TAT CAI DAT TREN VPS ${VPS_IP}!"
echo "Truy cap: http://${VPS_IP}"
echo "Kiem tra API: http://${VPS_IP}/api/health"
echo ""
echo "Buoc tiep theo (dien key that vao .env):"
echo "  nano ${APP_DIR}/.env"
echo "  (GEMINI_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ADMIN_USERNAME, ADMIN_PASSWORD)"
echo "  pm2 restart due-app --update-env"
echo "=========================================================="
