use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac};
use rand::RngCore;
use scrypt::{Params, scrypt};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Claims {
    pub id: String,
    pub username: String,
    pub role: String,
    pub csrf: String,
    pub iat: i64,
    pub exp: i64,
    #[serde(default)]
    pub ver: i64,
}

pub fn hash_password(password: &str) -> String {
    let mut salt = [0u8; 16];
    rand::rng().fill_bytes(&mut salt);
    let salt_hex = hex::encode(salt);
    let mut out = [0u8; 64];
    let params = Params::new(14, 8, 1, 64).expect("scrypt params");
    scrypt(password.as_bytes(), salt_hex.as_bytes(), &params, &mut out).expect("scrypt");
    format!("{}:{}", salt_hex, hex::encode(out))
}

pub fn verify_password(password: &str, stored: &str) -> bool {
    let Some((salt, hash)) = stored.split_once(':') else {
        return false;
    };
    if salt.is_empty() || hash.is_empty() {
        return false;
    }
    let Ok(expected) = hex::decode(hash) else {
        return false;
    };
    let mut actual = vec![0u8; expected.len()];
    if expected.len() != 64 {
        return false;
    }
    let params = Params::new(14, 8, 1, 64).expect("scrypt params");
    if scrypt(password.as_bytes(), salt.as_bytes(), &params, &mut actual).is_err() {
        return false;
    }
    // constant-time compare
    expected
        .iter()
        .zip(actual.iter())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b))
        == 0
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn internal_token(secret: &str) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(Sha256::digest(format!("lill-internal:{}", secret).as_bytes()))
}

pub fn generate_csrf() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

pub fn sign_jwt(
    secret: &str,
    user_id: &str,
    username: &str,
    role: &str,
    csrf: &str,
    token_version: i64,
    ttl_ms: i64,
) -> String {
    let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let now = now_ms();
    let claims = Claims {
        id: user_id.to_string(),
        username: username.to_string(),
        role: role.to_string(),
        csrf: csrf.to_string(),
        iat: now,
        exp: now + ttl_ms,
        ver: token_version,
    };
    let payload = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&claims).unwrap_or_default());
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac");
    mac.update(format!("{}.{}", header, payload).as_bytes());
    let sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    format!("{}.{}.{}", header, payload, sig)
}

pub fn verify_jwt(secret: &str, token: &str) -> Option<Claims> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let signing_input = format!("{}.{}", parts[0], parts[1]);
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(signing_input.as_bytes());
    let expected = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
    if expected.len() != parts[2].len() {
        return None;
    }
    let diff = expected
        .bytes()
        .zip(parts[2].bytes())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b));
    if diff != 0 {
        return None;
    }
    let payload = URL_SAFE_NO_PAD.decode(parts[1]).ok()?;
    let claims: Claims = serde_json::from_slice(&payload).ok()?;
    if claims.exp < now_ms() {
        return None;
    }
    Some(claims)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_hash_roundtrip() {
        let h = hash_password("correct horse battery staple");
        assert!(h.contains(':'));
        assert!(verify_password("correct horse battery staple", &h));
        assert!(!verify_password("wrong", &h));
        assert!(!verify_password("x", "malformed"));
    }

    #[test]
    fn jwt_roundtrip_and_csrf() {
        let secret = "test-secret";
        let csrf = generate_csrf();
        let token = sign_jwt(secret, "user-1", "alice", "admin", &csrf, 0, 60_000);
        let claims = verify_jwt(secret, &token).expect("valid jwt");
        assert_eq!(claims.id, "user-1");
        assert_eq!(claims.role, "admin");
        assert_eq!(claims.csrf, csrf);
        assert!(verify_jwt("other-secret", &token).is_none());
    }
}
