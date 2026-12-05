// backend/src/services/password.service.js
import bcrypt from "bcryptjs";

const COST = 12;
// Hash of a random, discarded secret at the same cost. Comparing against it when
// an account (or its password) does not exist keeps login timing uniform, so
// response time cannot be used to enumerate registered emails/phones.
const DUMMY_HASH = "$2b$12$nHDw.N66bkI3lVj4WHtureY4iGLhloov.iER3/EUeldu/OWnfjBj2";

export async function hashPassword(plain) {
  return bcrypt.hash(plain, COST);
}

export async function verifyPassword(plain, hash) {
  if (typeof plain !== "string") return false;
  if (!hash) {
    await bcrypt.compare(plain, DUMMY_HASH);
    return false;
  }
  return bcrypt.compare(plain, hash);
}
