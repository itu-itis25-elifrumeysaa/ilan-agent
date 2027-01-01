#!/usr/bin/env bash
# API anahtarını kaydeder ve agent'ı oturum açılınca başlayan servis yapar.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

if ! grep -qs '^ANTHROPIC_API_KEY=.' .env; then
  read -rsp "Anthropic API anahtarı (yazarken görünmez): " anahtar; echo
  [ -n "$anahtar" ] || { echo "Anahtar boş, çıkılıyor."; exit 1; }
  (umask 077; printf 'ANTHROPIC_API_KEY=%s\nMODEL=claude-sonnet-5-5\nWEB_ARAMA=1\n' "$anahtar" > .env)
fi

mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/ilan-agent.service <<EOF
[Unit]
Description=LinkedIn ilan analiz agent'i

[Service]
ExecStart="$(command -v python3)" "$PWD/agent.py"
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable ilan-agent
systemctl --user restart ilan-agent
sleep 1
systemctl --user is-active --quiet ilan-agent || { journalctl --user -u ilan-agent -n 20 --no-pager; exit 1; }

echo "Agent çalışıyor."
echo "Eşleştirme kodu: $(cat .token)"
