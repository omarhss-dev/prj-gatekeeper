import { hours, minutes } from '@nestjs/throttler';

/**
 * Seuils de limitation de débit, par adresse IP (audit P0-1).
 * Un seul endroit pour les lire et les justifier ; les controllers y renvoient.
 *
 * Stockage en mémoire, propre à chaque réplica : avec 2 réplicas, la limite
 * réelle double, et un redémarrage remet les compteurs à zéro. Assumé tant
 * qu'aucune mesure ne justifie un stockage partagé (Redis, audit P3-5).
 */
export const RATE_LIMITS = {
  // Plafond de toute route qui ne précise rien.
  global: { limit: 60, ttl: minutes(1) },
  // Bourrage d'identifiants, et un hachage Argon2 de 19 Mio par tentative.
  login: { limit: 5, ttl: minutes(1) },
  // Création de comptes en masse.
  register: { limit: 3, ttl: hours(1) },
  // Accaparement de sièges (le quota par acheteur viendra avec P0-2).
  reserve: { limit: 10, ttl: minutes(1) },
  // Route anonyme coûteuse : elle lit toute la table tickets de l'événement.
  seatMap: { limit: 30, ttl: minutes(1) },
};
