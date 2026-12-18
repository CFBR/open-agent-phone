#!/bin/bash
# ============================================================================
# One-shot setup: deploy the full stack on any Linux Docker host
# ============================================================================
#
# Usage:
#   1. Copy to your Docker host
#   2. Edit .env with your settings
#   3. ./setup.sh
#
# This script:
#   - Checks prerequisites (Docker, git)
#   - Pulls all required Docker images
#   - Builds custom images (freeswitch, api-server, voice-app)
#   - Pulls the default Ollama model (llama3.2:3b)
#   - Starts all containers via docker-compose.full.yml
#   - Shows status and logs
#
# Local defaults:
#   AI_BACKEND=ollama and TTS_PROVIDER=kokoro need no API keys
#
# CPU compatibility:
#   If your server runs under QEMU/KVM with an old virtual CPU,
#   FreeSWITCH will be built from source with AVX disabled.
#   This adds ~30min to setup time but ensures compatibility.
#
# ============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "${BOLD}Open Agent Phone full Docker setup${NC}"
echo ""

# ---- Prerequisites ----
echo -e "${BOLD}[1/6] Checking prerequisites${NC}"

if ! command -v docker &> /dev/null; then
    echo -e "${RED}✗ Docker not found. Install Docker first:${NC}"
    echo -e "  ${CYAN}curl -fsSL https://get.docker.com | sh${NC}"
    exit 1
fi

if ! docker info &> /dev/null; then
    echo -e "${RED}✗ Docker daemon not running. Start it:${NC}"
    echo -e "  ${CYAN}sudo systemctl start docker${NC}"
    exit 1
fi

# Check compose plugin
COMPOSE_CMD=""
if docker compose version &> /dev/null; then
    COMPOSE_CMD="docker compose"
elif docker-compose --version &> /dev/null; then
    COMPOSE_CMD="docker-compose"
else
    echo -e "${RED}✗ Docker Compose not found. Install it:${NC}"
    echo -e "  ${CYAN}sudo apt install docker-compose-plugin${NC}"
    exit 1
fi

echo "  Docker:        $(docker --version)"
echo "  Compose:       $($COMPOSE_CMD version)"
echo "  Architecture:  $(uname -m)"
echo ""

# Check if AVX is available (affects freeswitch build)
if ! grep -q ' avx ' /proc/cpuinfo 2>/dev/null; then
    echo -e "  ${YELLOW}! CPU lacks AVX; FreeSWITCH will be built from source${NC}"
    echo -e "  ${YELLOW}This adds ~30min to the first setup.${NC}"
    echo ""
fi

# ---- .env ----
echo -e "${BOLD}[2/6] Checking .env configuration${NC}"
if [ ! -f .env ]; then
    echo -e "  ${YELLOW}! No .env found; copied from .env.example${NC}"
    cp .env.example .env
    echo -e "  ${RED}✗ Edit .env with your settings before continuing${NC}"
    echo "  At minimum, set:"
    echo "    EXTERNAL_IP: your server's LAN IP"
    echo "    SIP_DOMAIN: your 3CX FQDN (if using 3CX)"
    echo "  Then re-run this script."
    exit 1
else
    echo -e "  ${GREEN}✓ .env found${NC}"
fi
echo ""

# Source env vars (without exporting them all)
set -a; source .env; set +a

# ---- Pull images ----
echo -e "${BOLD}[3/6] Pulling Docker images${NC}"

$COMPOSE_CMD -f docker-compose.full.yml pull drachtio kokoro-tts ollama 2>&1 | while IFS= read -r line; do
    if [[ $line == *"Pulled"* ]] || [[ $line == *" pulling"* ]] || [[ $line == *" already"* ]]; then
        echo -e "  ${GREEN}✓ $line${NC}"
    fi
done
echo -e "  ${GREEN}✓ Images pulled${NC}"
echo ""

# ---- Build custom images ----
echo -e "${BOLD}[4/6] Building custom Docker images${NC}"

echo "  Building freeswitch (compatibility build)"
$COMPOSE_CMD -f docker-compose.full.yml build freeswitch 2>&1 | tail -1

echo "  Building api-server"
$COMPOSE_CMD -f docker-compose.full.yml build ai-backend 2>&1 | tail -1

echo "  Building voice-app"
$COMPOSE_CMD -f docker-compose.full.yml build voice-app 2>&1 | tail -1

echo -e "  ${GREEN}✓ Custom images built${NC}"
echo ""

# ---- Pull Ollama model ----
echo -e "${BOLD}[5/6] Pulling default Ollama model${NC}"
if [ "$AI_BACKEND" = "ollama" ]; then
    MODEL="${OLLAMA_MODEL:-llama3.2:3b}"
    echo -e "  Model: ${CYAN}$MODEL${NC} (this may take a few minutes)"

    # Pull through Compose so the model lands in the same named volume the
    # service uses (Compose prefixes volume names with the project name).
    $COMPOSE_CMD -f docker-compose.full.yml up -d ollama
    sleep 3
    if $COMPOSE_CMD -f docker-compose.full.yml exec -T ollama ollama pull "$MODEL"; then
        echo -e "  ${GREEN}✓ Model pulled${NC}"
    else
        echo -e "  ${YELLOW}! Model pull failed; Ollama will retry on first query${NC}"
    fi
else
    echo "  Skipping: AI_BACKEND is $AI_BACKEND, not ollama"
fi
echo ""

# ---- Start services ----
echo -e "${BOLD}[6/6] Starting services${NC}"

$COMPOSE_CMD -f docker-compose.full.yml up -d 2>&1

echo ""
echo -e "${GREEN}✓ All services started${NC}"
echo ""
echo "  Status"
$COMPOSE_CMD -f docker-compose.full.yml ps 2>&1
echo ""
echo -e "  View logs:    ${CYAN}$COMPOSE_CMD -f docker-compose.full.yml logs -f${NC}"
echo -e "  Stop all:     ${CYAN}$COMPOSE_CMD -f docker-compose.full.yml down${NC}"
echo -e "  Voice API:    ${CYAN}http://${EXTERNAL_IP:-127.0.0.1}:3000${NC}"
echo ""
echo -e "  ${BOLD}First startup notes${NC}"
echo "  • Ollama will auto-pull the model on first query (~2min)."
echo "  • Kokoro TTS loads models on first TTS request (~30s)."
echo "  • Install the 3CX SBC natively, not in Docker."
echo "    See docker/sbc/Dockerfile for details."
echo ""
echo "  Local defaults"
echo "  AI_BACKEND=${AI_BACKEND:-ollama} + TTS_PROVIDER=${TTS_PROVIDER:-kokoro}"
echo -e "  ${GREEN}✓ No API keys needed${NC}"
