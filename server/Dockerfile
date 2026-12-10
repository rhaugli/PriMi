# PriMi-serveren for flerspiller: Node uten avhengigheter, SQLite fra Node selv (node:sqlite).
# Bruker samme motor og samme innhold som nettleseren. Kjører som brukeren «node», ikke root.
FROM node:24-alpine
WORKDIR /app
COPY web/motor.js web/runde.js web/
COPY server/spill.mjs server/server.mjs server/dagens.mjs server/
COPY modell/ modell/
COPY innhold/ innhold/
RUN mkdir /data && chown node:node /data
USER node
ENV PRIMI_DB=/data/primi.db PORT=8081
EXPOSE 8081
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.mjs"]
