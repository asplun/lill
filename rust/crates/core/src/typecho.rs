//! Typecho 1.2+ 原生 `.dat` 数据备份解析器。
//!
//! 格式来源：Typecho `var/Widget/Backup.php` 与 `var/Typecho/Common.php`。
//! 文件由 21 字节头尾标记 `%TYPECHO_BACKUP_0001%` 包裹，中间是若干条记录：
//! `type(u16 LE) headerLen(u16 LE) bodyLen(u32 LE) header(JSON) body md5(32 hex)`。
//! header 是按列顺序排列的 `{字段名: 字节长度或 null}`，body 是字段值按顺序拼接。

use std::fmt;

const HEADER_LEN: usize = 21;
const HEADER_PREFIX: &[u8] = b"%TYPECHO_BACKUP_";
const SUPPORTED_VERSION: &str = "0001";

const TYPE_CONTENTS: u16 = 1;
const TYPE_COMMENTS: u16 = 2;
const TYPE_METAS: u16 = 3;
const TYPE_RELATIONSHIPS: u16 = 4;
const TYPE_USERS: u16 = 5;
const TYPE_FIELDS: u16 = 6;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseError(pub String);

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ParseError {}

fn parse_err(msg: impl Into<String>) -> ParseError {
    ParseError(msg.into())
}

#[derive(Debug, Clone, Default)]
pub struct ContentRow {
    pub cid: i64,
    pub title: String,
    pub slug: String,
    pub created: i64,
    pub modified: i64,
    pub text: String,
    pub order: i64,
    pub author_id: i64,
    pub template: String,
    pub kind: String,
    pub status: String,
    pub password: String,
    pub comments_num: i64,
    pub allow_comment: i64,
    pub allow_ping: i64,
    pub allow_feed: i64,
    pub parent: i64,
}

#[derive(Debug, Clone, Default)]
pub struct CommentRow {
    pub coid: i64,
    pub cid: i64,
    pub created: i64,
    pub author: String,
    pub author_id: i64,
    pub mail: String,
    pub url: String,
    pub ip: String,
    pub agent: String,
    pub text: String,
    pub kind: String,
    pub status: String,
    pub parent: i64,
}

#[derive(Debug, Clone, Default)]
pub struct MetaRow {
    pub mid: i64,
    pub name: String,
    pub slug: String,
    pub kind: String,
    pub description: String,
    pub order: i64,
    pub parent: i64,
}

#[derive(Debug, Clone, Default)]
pub struct UserRow {
    pub uid: i64,
    pub name: String,
    pub mail: String,
    pub url: String,
    pub screen_name: String,
    pub created: i64,
    pub group: String,
}

#[derive(Debug, Clone, Default)]
pub struct FieldRow {
    pub cid: i64,
    pub name: String,
    pub kind: String,
    pub str_value: String,
    pub int_value: i64,
    pub float_value: f64,
}

#[derive(Debug, Default, Clone)]
pub struct TypechoBackup {
    pub version: String,
    pub record_count: usize,
    pub contents: Vec<ContentRow>,
    pub comments: Vec<CommentRow>,
    pub metas: Vec<MetaRow>,
    pub relationships: Vec<(i64, i64)>,
    pub users: Vec<UserRow>,
    pub fields: Vec<FieldRow>,
    pub unknown_records: usize,
}

/// 解析 Typecho 原生 `.dat` 备份文件。
pub fn parse_backup(data: &[u8]) -> Result<TypechoBackup, ParseError> {
    if data.len() < HEADER_LEN * 2 + 8 {
        return Err(parse_err(
            "不是有效的 Typecho .dat 备份文件（文件过短或格式错误）",
        ));
    }
    let header = &data[..HEADER_LEN];
    let footer = &data[data.len() - HEADER_LEN..];
    let version = parse_marker(header)?;
    if footer != header {
        return Err(parse_err(
            "不是有效的 Typecho .dat 备份文件（头尾标记不一致）",
        ));
    }
    if version != SUPPORTED_VERSION {
        return Err(parse_err(format!(
            "不支持的 Typecho 备份版本：{version}（当前支持 {SUPPORTED_VERSION}）"
        )));
    }

    let mut backup = TypechoBackup {
        version: version.to_string(),
        ..Default::default()
    };
    let mut offset = HEADER_LEN;
    let body_end = data.len() - HEADER_LEN;
    while offset < body_end {
        if offset + 8 > body_end {
            return Err(parse_err("Typecho 备份记录被截断"));
        }
        let meta = &data[offset..offset + 8];
        let kind = u16::from_le_bytes([meta[0], meta[1]]);
        let header_len = u16::from_le_bytes([meta[2], meta[3]]) as usize;
        let body_len = u32::from_le_bytes([meta[4], meta[5], meta[6], meta[7]]) as usize;
        let header_start = offset + 8;
        let body_start = header_start
            .checked_add(header_len)
            .ok_or_else(|| parse_err("Typecho 备份记录长度溢出"))?;
        let checksum_start = body_start
            .checked_add(body_len)
            .ok_or_else(|| parse_err("Typecho 备份记录长度溢出"))?;
        let record_end = checksum_start
            .checked_add(32)
            .ok_or_else(|| parse_err("Typecho 备份记录长度溢出"))?;
        if record_end > body_end {
            return Err(parse_err("Typecho 备份记录被截断"));
        }
        let header_bytes = &data[header_start..body_start];
        let body_bytes = &data[body_start..checksum_start];
        let checksum = &data[checksum_start..record_end];
        let digest = md5_hex(&data[offset..checksum_start]);
        if checksum != digest.as_bytes() {
            return Err(parse_err(format!(
                "Typecho 备份记录校验失败（第 {} 条 MD5 不匹配）",
                backup.record_count + 1
            )));
        }

        let schema = parse_schema(header_bytes)?;
        let mut fields: Vec<(String, Option<String>)> = Vec::with_capacity(schema.len());
        let mut cursor = 0usize;
        for (name, len) in schema {
            let value = match len {
                None => None,
                Some(len) => {
                    let end = cursor
                        .checked_add(len)
                        .ok_or_else(|| parse_err("Typecho 备份字段长度溢出"))?;
                    if end > body_bytes.len() {
                        return Err(parse_err("Typecho 备份字段数据不完整"));
                    }
                    let text = String::from_utf8_lossy(&body_bytes[cursor..end]).into_owned();
                    cursor = end;
                    Some(text)
                }
            };
            fields.push((name, value));
        }
        if cursor != body_bytes.len() {
            return Err(parse_err("Typecho 备份字段长度与数据不一致"));
        }

        let get = |key: &str| -> Option<&str> {
            fields
                .iter()
                .find(|(k, _)| k == key)
                .and_then(|(_, v)| v.as_deref())
        };
        let get_or =
            |key: &str, default: &str| -> String { get(key).unwrap_or(default).to_string() };
        let get_i64 =
            |key: &str| -> i64 { get(key).and_then(|v| v.trim().parse().ok()).unwrap_or(0) };
        let get_f64 =
            |key: &str| -> f64 { get(key).and_then(|v| v.trim().parse().ok()).unwrap_or(0.0) };

        match kind {
            TYPE_CONTENTS => backup.contents.push(ContentRow {
                cid: get_i64("cid"),
                title: get_or("title", ""),
                slug: get_or("slug", ""),
                created: get_i64("created"),
                modified: get_i64("modified"),
                text: get_or("text", ""),
                order: get_i64("order"),
                author_id: get_i64("authorId"),
                template: get_or("template", ""),
                kind: get_or("type", "post"),
                status: get_or("status", "publish"),
                password: get_or("password", ""),
                comments_num: get_i64("commentsNum"),
                allow_comment: get_i64("allowComment"),
                allow_ping: get_i64("allowPing"),
                allow_feed: get_i64("allowFeed"),
                parent: get_i64("parent"),
            }),
            TYPE_COMMENTS => backup.comments.push(CommentRow {
                coid: get_i64("coid"),
                cid: get_i64("cid"),
                created: get_i64("created"),
                author: get_or("author", ""),
                author_id: get_i64("authorId"),
                mail: get_or("mail", ""),
                url: get_or("url", ""),
                ip: get_or("ip", ""),
                agent: get_or("agent", ""),
                text: get_or("text", ""),
                kind: get_or("type", "comment"),
                status: get_or("status", "approved"),
                parent: get_i64("parent"),
            }),
            TYPE_METAS => backup.metas.push(MetaRow {
                mid: get_i64("mid"),
                name: get_or("name", ""),
                slug: get_or("slug", ""),
                kind: get_or("type", ""),
                description: get_or("description", ""),
                order: get_i64("order"),
                parent: get_i64("parent"),
            }),
            TYPE_RELATIONSHIPS => {
                backup.relationships.push((get_i64("cid"), get_i64("mid")));
            }
            TYPE_USERS => backup.users.push(UserRow {
                uid: get_i64("uid"),
                name: get_or("name", ""),
                mail: get_or("mail", ""),
                url: get_or("url", ""),
                screen_name: get_or("screenName", ""),
                created: get_i64("created"),
                group: get_or("group", "subscriber"),
            }),
            TYPE_FIELDS => backup.fields.push(FieldRow {
                cid: get_i64("cid"),
                name: get_or("name", ""),
                kind: get_or("type", "str"),
                str_value: get_or("str_value", ""),
                int_value: get_i64("int_value"),
                float_value: get_f64("float_value"),
            }),
            _ => backup.unknown_records += 1,
        }
        backup.record_count += 1;
        offset = record_end;
    }
    if offset != body_end {
        return Err(parse_err("Typecho 备份文件格式错误"));
    }
    Ok(backup)
}

fn parse_marker(bytes: &[u8]) -> Result<String, ParseError> {
    if bytes.len() != HEADER_LEN
        || !bytes.starts_with(HEADER_PREFIX)
        || bytes[HEADER_LEN - 1] != b'%'
    {
        return Err(parse_err(
            "不是有效的 Typecho .dat 备份文件（缺少 %TYPECHO_BACKUP_xxxx% 标记）",
        ));
    }
    let version = &bytes[HEADER_LEN - 5..HEADER_LEN - 1];
    if !version
        .iter()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err(parse_err(
            "不是有效的 Typecho .dat 备份文件（版本标记错误）",
        ));
    }
    Ok(String::from_utf8_lossy(version).into_owned())
}

/// 解析记录 header 中的 JSON 对象，保留字段顺序。
fn parse_schema(header: &[u8]) -> Result<Vec<(String, Option<usize>)>, ParseError> {
    let text =
        std::str::from_utf8(header).map_err(|_| parse_err("Typecho 备份记录头不是有效 UTF-8"))?;
    let bytes = text.as_bytes();
    let mut pos = 0usize;
    let skip_ws = |pos: &mut usize| {
        while *pos < bytes.len() && matches!(bytes[*pos], b' ' | b'\t' | b'\n' | b'\r') {
            *pos += 1;
        }
    };
    skip_ws(&mut pos);
    if bytes.get(pos) != Some(&b'{') {
        return Err(parse_err("Typecho 备份记录头不是 JSON 对象"));
    }
    pos += 1;
    let mut out = Vec::new();
    loop {
        skip_ws(&mut pos);
        match bytes.get(pos) {
            Some(b'}') => {
                pos += 1;
                break;
            }
            Some(b',') => {
                pos += 1;
                continue;
            }
            Some(b'"') => {}
            _ => return Err(parse_err("Typecho 备份记录头格式错误")),
        }
        let name = parse_json_string(bytes, &mut pos)?;
        skip_ws(&mut pos);
        if bytes.get(pos) != Some(&b':') {
            return Err(parse_err("Typecho 备份记录头格式错误"));
        }
        pos += 1;
        skip_ws(&mut pos);
        if text[pos..].starts_with("null") {
            out.push((name, None));
            pos += 4;
        } else {
            let start = pos;
            while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                pos += 1;
            }
            if start == pos {
                return Err(parse_err("Typecho 备份记录头字段长度无效"));
            }
            let len: usize = text[start..pos]
                .parse()
                .map_err(|_| parse_err("Typecho 备份记录头字段长度无效"))?;
            out.push((name, Some(len)));
        }
        skip_ws(&mut pos);
        match bytes.get(pos) {
            Some(b',') => pos += 1,
            Some(b'}') => {
                pos += 1;
                break;
            }
            _ => return Err(parse_err("Typecho 备份记录头格式错误")),
        }
    }
    skip_ws(&mut pos);
    if pos != bytes.len() {
        return Err(parse_err("Typecho 备份记录头包含多余内容"));
    }
    Ok(out)
}

fn parse_json_string(bytes: &[u8], pos: &mut usize) -> Result<String, ParseError> {
    if bytes.get(*pos) != Some(&b'"') {
        return Err(parse_err("Typecho 备份记录头格式错误"));
    }
    *pos += 1;
    let mut out = String::new();
    while *pos < bytes.len() {
        let b = bytes[*pos];
        *pos += 1;
        match b {
            b'"' => return Ok(out),
            b'\\' => {
                let esc = *bytes
                    .get(*pos)
                    .ok_or_else(|| parse_err("Typecho 备份记录头字符串未结束"))?;
                *pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{0008}'),
                    b'f' => out.push('\u{000c}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let hex = bytes
                            .get(*pos..*pos + 4)
                            .ok_or_else(|| parse_err("Typecho 备份记录头转义错误"))?;
                        let code = u32::from_str_radix(std::str::from_utf8(hex).unwrap_or(""), 16)
                            .map_err(|_| parse_err("Typecho 备份记录头转义错误"))?;
                        *pos += 4;
                        out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
                    }
                    _ => return Err(parse_err("Typecho 备份记录头转义错误")),
                }
            }
            _ => {
                // 字段名均为 ASCII，直接按字节追加；非 ASCII 原样保留。
                let ch_len = if b < 0x80 {
                    1
                } else if b >> 5 == 0b110 {
                    2
                } else if b >> 4 == 0b1110 {
                    3
                } else {
                    4
                };
                let start = *pos - 1;
                let end = start + ch_len;
                if end > bytes.len() {
                    return Err(parse_err("Typecho 备份记录头字符串未结束"));
                }
                out.push_str(&String::from_utf8_lossy(&bytes[start..end]));
                *pos = end;
            }
        }
    }
    Err(parse_err("Typecho 备份记录头字符串未结束"))
}

// ─── MD5 (RFC 1321) ───

const MD5_SHIFT: [u32; 64] = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
    14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15,
    21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K: [u32; 64] = [
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
];

fn md5_digest(input: &[u8]) -> [u8; 16] {
    let mut data = input.to_vec();
    let bit_len = (input.len() as u64).wrapping_mul(8);
    data.push(0x80);
    while data.len() % 64 != 56 {
        data.push(0);
    }
    data.extend_from_slice(&bit_len.to_le_bytes());

    let mut a0: u32 = 0x67452301;
    let mut b0: u32 = 0xefcdab89;
    let mut c0: u32 = 0x98badcfe;
    let mut d0: u32 = 0x10325476;

    for chunk in data.as_chunks::<64>().0 {
        let mut m = [0u32; 16];
        for (i, word) in m.iter_mut().enumerate() {
            let base = i * 4;
            *word = u32::from_le_bytes([
                chunk[base],
                chunk[base + 1],
                chunk[base + 2],
                chunk[base + 3],
            ]);
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i / 16 {
                0 => ((b & c) | (!b & d), i),
                1 => ((d & b) | (!d & c), (5 * i + 1) % 16),
                2 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | !d), (7 * i) % 16),
            };
            let tmp = d;
            d = c;
            c = b;
            let sum = a.wrapping_add(f).wrapping_add(MD5_K[i]).wrapping_add(m[g]);
            b = b.wrapping_add(sum.rotate_left(MD5_SHIFT[i]));
            a = tmp;
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut out = [0u8; 16];
    out[..4].copy_from_slice(&a0.to_le_bytes());
    out[4..8].copy_from_slice(&b0.to_le_bytes());
    out[8..12].copy_from_slice(&c0.to_le_bytes());
    out[12..16].copy_from_slice(&d0.to_le_bytes());
    out
}

fn md5_hex(input: &[u8]) -> String {
    hex::encode(md5_digest(input))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(kind: u16, schema: &str, body: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        let header = schema.as_bytes();
        out.extend_from_slice(&kind.to_le_bytes());
        out.extend_from_slice(&(header.len() as u16).to_le_bytes());
        out.extend_from_slice(&(body.len() as u32).to_le_bytes());
        out.extend_from_slice(header);
        out.extend_from_slice(body);
        let digest = md5_hex(&out);
        out.extend_from_slice(digest.as_bytes());
        out
    }

    fn backup(records: &[Vec<u8>]) -> Vec<u8> {
        let marker = b"%TYPECHO_BACKUP_0001%";
        let mut out = Vec::new();
        out.extend_from_slice(marker);
        for r in records {
            out.extend_from_slice(r);
        }
        out.extend_from_slice(marker);
        out
    }

    #[test]
    fn md5_vectors() {
        assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(
            md5_hex(b"message digest"),
            "f96b697d7cb7938d525a2f31aaf161d0"
        );
    }

    #[test]
    fn parses_typecho_backup() {
        let content_header = r#"{"cid":1,"title":5,"slug":4,"created":10,"modified":10,"text":6,"order":1,"authorId":1,"template":0,"type":4,"status":7,"password":null,"commentsNum":1,"allowComment":1,"allowPing":1,"allowFeed":1,"parent":1}"#;
        let content_body = concat!(
            "1",
            "Hello",
            "post",
            "1700000000",
            "1700000100",
            "# Body",
            "0",
            "1",
            "",
            "page",
            "publish",
            "0",
            "1",
            "1",
            "1",
            "0"
        );
        let rel_header = r#"{"cid":1,"mid":2}"#;
        let rel_body = "110";
        let data = backup(&[
            record(TYPE_CONTENTS, content_header, content_body.as_bytes()),
            record(TYPE_RELATIONSHIPS, rel_header, rel_body.as_bytes()),
            record(99, r#"{"x":1}"#, b"z"),
        ]);
        let parsed = parse_backup(&data).expect("valid backup");
        assert_eq!(parsed.version, "0001");
        assert_eq!(parsed.record_count, 3);
        assert_eq!(parsed.unknown_records, 1);
        assert_eq!(parsed.contents.len(), 1);
        let c = &parsed.contents[0];
        assert_eq!(c.cid, 1);
        assert_eq!(c.title, "Hello");
        assert_eq!(c.slug, "post");
        assert_eq!(c.kind, "page");
        assert_eq!(c.password, "");
        assert_eq!(parsed.relationships, vec![(1, 10)]);
    }

    #[test]
    fn rejects_bad_checksum_and_plain_text() {
        assert!(parse_backup(b"not a typecho backup").is_err());
        let mut data = backup(&[record(1, r#"{"cid":1}"#, b"1")]);
        let len = data.len();
        data[len - 40] ^= 0xff;
        assert!(parse_backup(&data).is_err());
    }
}
