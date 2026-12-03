# Varselkontoret: sender varsler fra spillserveren videre til ntfy.sh. Eneste PriMi-container med vei ut.
FROM node:24-alpine
WORKDIR /app
COPY varsel/varsel.mjs .
USER node
ENV PORT=8082
CMD ["node", "varsel.mjs"]
