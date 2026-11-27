// Shared with the backoffice: the rules live in @bizgo/contracts so every form checks input identically.
export {
  checkIdentity,
  checkName,
  checkPassword,
  fieldOfServerMessage,
  identityKind,
  isEmail,
  isVnPhone,
} from '@bizgo/contracts';
export type { IdentityKind, IdentityProblem, PasswordProblem } from '@bizgo/contracts';
