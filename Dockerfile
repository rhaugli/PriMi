# PriMi: statiske filer servert av nginx. Spillet kjører i nettleseren; serveren gjør nesten ingenting.
# Uprivilegert nginx: kjører som bruker 101 og lytter på 8080. Oppdater versjonen når det kommer sikkerhetsfikser.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY web/ /usr/share/nginx/html/
COPY modell/ /usr/share/nginx/html/modell/
COPY innhold/ /usr/share/nginx/html/innhold/
# Versjonsmerke på filene (?v=dev blir byggetidspunktet), så mobilen henter nye filer etter hver publisering.
USER root
RUN V=$(date +%s) && sed -i "s/?v=dev/?v=$V/g" /usr/share/nginx/html/index.html /usr/share/nginx/html/app.js
USER 101
