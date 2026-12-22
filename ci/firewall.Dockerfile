# The bypass test behind a real firewall: docker build -f ci/firewall.Dockerfile -t farebox-firewall . && docker run --rm --cap-add NET_ADMIN farebox-firewall
FROM node:22.23.3-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends iptables && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund
CMD ["sh", "ci/firewall.sh"]
