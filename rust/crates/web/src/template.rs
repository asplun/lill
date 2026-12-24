use regex::Regex;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

#[derive(Clone, Debug)]
pub enum Node {
    Text(String),
    Out(String),
    If(Vec<(String, Vec<Node>)>, Option<Vec<Node>>),
    Loop {
        expr: String,
        var: String,
        key: Option<String>,
        body: Vec<Node>,
    },
    Include(String),
}

#[derive(Clone)]
struct Cached {
    mtime: Option<SystemTime>,
    nodes: Vec<Node>,
}

pub struct ThemeEngine {
    pub themes_dir: PathBuf,
    cache: Mutex<HashMap<PathBuf, Cached>>,
}

impl ThemeEngine {
    pub fn new(themes_dir: PathBuf) -> Self {
        Self {
            themes_dir,
            cache: Mutex::new(HashMap::new()),
        }
    }

    fn load_nodes(&self, theme_dir: &Path, name: &str) -> Option<Vec<Node>> {
        if name.is_empty()
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return None;
        }
        let path = theme_dir.join(format!("{}.html", name));
        let meta = fs::metadata(&path).ok()?;
        let mtime = meta.modified().ok();
        let key = path.clone();
        if let Ok(cache) = self.cache.lock()
            && let Some(hit) = cache.get(&key)
            && hit.mtime == mtime
        {
            return Some(hit.nodes.clone());
        }
        let source = fs::read_to_string(&path).ok()?;
        let tokens = tokenize(&source);
        let nodes = parse_nodes(&tokens).ok()?;
        if let Ok(mut cache) = self.cache.lock() {
            cache.insert(
                key,
                Cached {
                    mtime,
                    nodes: nodes.clone(),
                },
            );
        }
        Some(nodes)
    }

    pub fn render_page(
        &self,
        theme_id: &str,
        template_name: &str,
        root: &Map<String, Value>,
    ) -> Option<String> {
        let theme_dir = self.themes_dir.join(theme_id);
        let mut candidates = vec![template_name.to_string()];
        if template_name != "page" {
            candidates.push("page".into());
        }
        candidates.push("index".into());
        candidates.dedup();
        for name in candidates {
            let Some(nodes) = self.load_nodes(&theme_dir, &name) else {
                continue;
            };
            let mut scope = root.clone();
            let mut out = String::new();
            let mut stack = Vec::new();
            let mut budget = 8 * 1024 * 1024usize;
            render_nodes(
                &nodes,
                &mut scope,
                self,
                &theme_dir,
                &mut out,
                0,
                &mut stack,
                &mut budget,
            );
            return Some(out);
        }
        None
    }

    pub fn render_partial(
        &self,
        theme_id: &str,
        name: &str,
        root: &Map<String, Value>,
    ) -> Option<String> {
        let theme_dir = self.themes_dir.join(theme_id);
        let nodes = self.load_nodes(&theme_dir, name)?;
        let mut scope = root.clone();
        let mut out = String::new();
        let mut stack = Vec::new();
        let mut budget = 8 * 1024 * 1024usize;
        render_nodes(
            &nodes,
            &mut scope,
            self,
            &theme_dir,
            &mut out,
            0,
            &mut stack,
            &mut budget,
        );
        Some(out)
    }
}

#[derive(Debug, Clone)]
enum Tok {
    Text(String),
    Out(String),
    If(String),
    ElseIf(String),
    Else,
    EndIf,
    Loop {
        expr: String,
        var: String,
        key: Option<String>,
    },
    EndLoop,
    Include(String),
}

fn loop_regex() -> &'static Regex {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^(.+?)\s+as\s+(\$[\w$]+)\s*(?:=>\s*(\$[\w$]+))?$").expect("valid loop regex")
    })
}

fn tokenize(src: &str) -> Vec<Tok> {
    let mut tokens = Vec::new();
    let mut text = String::new();
    let bytes = src.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = src[i..].chars().next().unwrap();
        if ch != '{' {
            text.push(ch);
            i += ch.len_utf8();
            continue;
        }
        if src[i..].starts_with("{*") {
            if let Some(end) = src[i + 2..].find("*}") {
                i = i + 2 + end + 2;
                continue;
            } else {
                text.push_str(&src[i..]);
                break;
            }
        }
        let Some(end_rel) = src[i + 1..].find('}') else {
            text.push_str(&src[i..]);
            break;
        };
        let end = i + 1 + end_rel;
        let tag = src[i + 1..end].trim();
        let parsed = if let Some(rest) = tag.strip_prefix('$') {
            Some(Tok::Out(format!("${}", rest)))
        } else if let Some(cond) = tag.strip_prefix("if ") {
            Some(Tok::If(cond.trim().to_string()))
        } else if let Some(cond) = tag
            .strip_prefix("else if ")
            .or_else(|| tag.strip_prefix("elseif "))
        {
            Some(Tok::ElseIf(cond.trim().to_string()))
        } else if tag == "else" {
            Some(Tok::Else)
        } else if tag == "/if" {
            Some(Tok::EndIf)
        } else if tag == "/loop" {
            Some(Tok::EndLoop)
        } else if let Some(rest) = tag.strip_prefix("loop ") {
            if let Some(caps) = loop_regex().captures(rest.trim()) {
                let expr = caps
                    .get(1)
                    .map(|m| m.as_str().trim().to_string())
                    .unwrap_or_default();
                let var = caps
                    .get(2)
                    .map(|m| m.as_str().trim_start_matches('$').to_string())
                    .unwrap_or_default();
                let key = caps
                    .get(3)
                    .map(|m| m.as_str().trim_start_matches('$').to_string());
                Some(Tok::Loop { expr, var, key })
            } else {
                None
            }
        } else {
            tag.strip_prefix("include ").map(|rest| {
                Tok::Include(
                    rest.trim()
                        .trim_matches(|c| c == '\'' || c == '"')
                        .to_string(),
                )
            })
        };
        if let Some(tok) = parsed {
            if !text.is_empty() {
                tokens.push(Tok::Text(std::mem::take(&mut text)));
            }
            tokens.push(tok);
            i = end + 1;
        } else {
            text.push('{');
            i += 1;
        }
    }
    if !text.is_empty() {
        tokens.push(Tok::Text(text));
    }
    tokens
}

fn parse_nodes(tokens: &[Tok]) -> Result<Vec<Node>, String> {
    let mut idx = 0usize;
    let (nodes, stop) = parse_block(tokens, &mut idx, &[])?;
    if stop.is_some() {
        return Err("unexpected closing tag".into());
    }
    Ok(nodes)
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Stop {
    EndIf,
    Else,
    ElseIf,
    EndLoop,
}

fn parse_block(
    tokens: &[Tok],
    idx: &mut usize,
    allowed: &[Stop],
) -> Result<(Vec<Node>, Option<Stop>), String> {
    let mut nodes = Vec::new();
    while *idx < tokens.len() {
        match &tokens[*idx] {
            Tok::Text(t) => {
                nodes.push(Node::Text(t.clone()));
                *idx += 1;
            }
            Tok::Out(e) => {
                nodes.push(Node::Out(e.clone()));
                *idx += 1;
            }
            Tok::Include(name) => {
                nodes.push(Node::Include(name.clone()));
                *idx += 1;
            }
            Tok::If(cond) => {
                *idx += 1;
                let mut branches = Vec::new();
                let mut current_cond = cond.clone();
                let mut else_nodes: Option<Vec<Node>> = None;
                loop {
                    let (body, stop) =
                        parse_block(tokens, idx, &[Stop::ElseIf, Stop::Else, Stop::EndIf])?;
                    match stop {
                        Some(Stop::ElseIf) => {
                            if let Tok::ElseIf(c) = &tokens[*idx] {
                                current_cond = c.clone();
                                *idx += 1;
                            }
                            branches.push((current_cond.clone(), body));
                        }
                        Some(Stop::Else) => {
                            *idx += 1;
                            let (else_body, stop2) = parse_block(tokens, idx, &[Stop::EndIf])?;
                            if stop2 != Some(Stop::EndIf) {
                                return Err("unclosed if".into());
                            }
                            else_nodes = Some(else_body);
                            *idx += 1;
                            branches.push((current_cond.clone(), body));
                            break;
                        }
                        Some(Stop::EndIf) => {
                            branches.push((current_cond.clone(), body));
                            *idx += 1;
                            break;
                        }
                        _ => return Err("unclosed if".into()),
                    }
                }
                nodes.push(Node::If(branches, else_nodes));
            }
            Tok::Loop { expr, var, key } => {
                let expr = expr.clone();
                let var = var.clone();
                let key = key.clone();
                *idx += 1;
                let (body, stop) = parse_block(tokens, idx, &[Stop::EndLoop])?;
                if stop != Some(Stop::EndLoop) {
                    return Err("unclosed loop".into());
                }
                *idx += 1;
                nodes.push(Node::Loop {
                    expr,
                    var,
                    key,
                    body,
                });
            }
            Tok::EndIf => {
                if allowed.contains(&Stop::EndIf) {
                    return Ok((nodes, Some(Stop::EndIf)));
                }
                return Err("unexpected /if".into());
            }
            Tok::Else => {
                if allowed.contains(&Stop::Else) {
                    return Ok((nodes, Some(Stop::Else)));
                }
                return Err("unexpected else".into());
            }
            Tok::ElseIf(_) => {
                if allowed.contains(&Stop::ElseIf) {
                    return Ok((nodes, Some(Stop::ElseIf)));
                }
                return Err("unexpected elseif".into());
            }
            Tok::EndLoop => {
                if allowed.contains(&Stop::EndLoop) {
                    return Ok((nodes, Some(Stop::EndLoop)));
                }
                return Err("unexpected /loop".into());
            }
        }
    }
    if !allowed.is_empty() {
        return Err("unexpected end of template".into());
    }
    Ok((nodes, None))
}

fn push_bounded(out: &mut String, text: &str, budget: &mut usize) {
    if *budget == 0 {
        return;
    }
    if text.len() > *budget {
        let mut end = *budget;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        out.push_str(&text[..end]);
        *budget = 0;
    } else {
        out.push_str(text);
        *budget -= text.len();
    }
}

fn render_nodes(
    nodes: &[Node],
    scope: &mut Map<String, Value>,
    engine: &ThemeEngine,
    theme_dir: &Path,
    out: &mut String,
    depth: usize,
    include_stack: &mut Vec<String>,
    budget: &mut usize,
) {
    if depth > 64 || *budget == 0 {
        return;
    }
    for node in nodes {
        if *budget == 0 {
            return;
        }
        match node {
            Node::Text(t) => push_bounded(out, t, budget),
            Node::Out(expr) => {
                let rendered = eval_output(expr, scope);
                push_bounded(out, &rendered, budget);
            }
            Node::If(branches, else_nodes) => {
                let mut matched = false;
                for (cond, body) in branches {
                    if truthy(&eval_expr(cond, scope)) {
                        render_nodes(
                            body,
                            scope,
                            engine,
                            theme_dir,
                            out,
                            depth + 1,
                            include_stack,
                            budget,
                        );
                        matched = true;
                        break;
                    }
                }
                if !matched && let Some(else_body) = else_nodes {
                    render_nodes(
                        else_body,
                        scope,
                        engine,
                        theme_dir,
                        out,
                        depth + 1,
                        include_stack,
                        budget,
                    );
                }
            }
            Node::Loop {
                expr,
                var,
                key,
                body,
            } => {
                let value = eval_expr(expr, scope);
                let entries: Vec<(Value, Value)> = match value {
                    Value::Array(arr) => arr
                        .into_iter()
                        .enumerate()
                        .map(|(i, v)| (json!(i), v))
                        .collect(),
                    Value::Object(obj) => obj
                        .into_iter()
                        .map(|(k, v)| (Value::String(k), v))
                        .collect(),
                    _ => Vec::new(),
                };
                let prev_val = scope.get(var).cloned();
                let prev_key = key.as_ref().and_then(|k| scope.get(k).cloned());
                for (k, v) in entries {
                    scope.insert(var.clone(), v);
                    if let Some(kn) = key {
                        scope.insert(kn.clone(), k);
                    }
                    render_nodes(
                        body,
                        scope,
                        engine,
                        theme_dir,
                        out,
                        depth + 1,
                        include_stack,
                        budget,
                    );
                }
                match prev_val {
                    Some(v) => {
                        scope.insert(var.clone(), v);
                    }
                    None => {
                        scope.remove(var);
                    }
                }
                if let Some(kn) = key {
                    match prev_key {
                        Some(v) => {
                            scope.insert(kn.clone(), v);
                        }
                        None => {
                            scope.remove(kn);
                        }
                    }
                }
            }
            Node::Include(name) => {
                if include_stack.iter().any(|n| n == name) {
                    continue;
                }
                if let Some(nodes) = engine.load_nodes(theme_dir, name) {
                    include_stack.push(name.clone());
                    render_nodes(
                        &nodes,
                        scope,
                        engine,
                        theme_dir,
                        out,
                        depth + 1,
                        include_stack,
                        budget,
                    );
                    include_stack.pop();
                }
            }
        }
    }
}

// ─── Expression evaluation ───

#[derive(Clone, Debug, PartialEq)]
enum ETok {
    Var(String),
    Ident(String),
    Str(String),
    Num(f64),
    Dot,
    LBracket,
    RBracket,
    LParen,
    RParen,
    Comma,
    Question,
    Colon,
    Bang,
    Minus,
    Plus,
    Star,
    Slash,
    Eq,
    Ne,
    Lt,
    Gt,
    Le,
    Ge,
    And,
    Or,
}

fn lex_expr(src: &str) -> Vec<ETok> {
    let chars: Vec<char> = src.chars().collect();
    let mut out = Vec::new();
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        match c {
            '$' => {
                i += 1;
                let start = i;
                while i < chars.len()
                    && (chars[i].is_alphanumeric() || chars[i] == '_' || chars[i] == '$')
                {
                    i += 1;
                }
                out.push(ETok::Var(chars[start..i].iter().collect()));
            }
            '.' => {
                out.push(ETok::Dot);
                i += 1;
            }
            '[' => {
                out.push(ETok::LBracket);
                i += 1;
            }
            ']' => {
                out.push(ETok::RBracket);
                i += 1;
            }
            '(' => {
                out.push(ETok::LParen);
                i += 1;
            }
            ')' => {
                out.push(ETok::RParen);
                i += 1;
            }
            ',' => {
                out.push(ETok::Comma);
                i += 1;
            }
            '?' => {
                out.push(ETok::Question);
                i += 1;
            }
            ':' => {
                out.push(ETok::Colon);
                i += 1;
            }
            '+' => {
                out.push(ETok::Plus);
                i += 1;
            }
            '-' => {
                out.push(ETok::Minus);
                i += 1;
            }
            '*' => {
                out.push(ETok::Star);
                i += 1;
            }
            '/' => {
                out.push(ETok::Slash);
                i += 1;
            }
            '&' if i + 1 < chars.len() && chars[i + 1] == '&' => {
                out.push(ETok::And);
                i += 2;
            }
            '|' if i + 1 < chars.len() && chars[i + 1] == '|' => {
                out.push(ETok::Or);
                i += 2;
            }
            '=' if i + 1 < chars.len() && chars[i + 1] == '=' => {
                out.push(ETok::Eq);
                i += 2;
                if i < chars.len() && chars[i] == '=' {
                    i += 1;
                }
            }
            '!' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(ETok::Ne);
                    i += 2;
                    if i < chars.len() && chars[i] == '=' {
                        i += 1;
                    }
                } else {
                    out.push(ETok::Bang);
                    i += 1;
                }
            }
            '<' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(ETok::Le);
                    i += 2;
                } else {
                    out.push(ETok::Lt);
                    i += 1;
                }
            }
            '>' => {
                if i + 1 < chars.len() && chars[i + 1] == '=' {
                    out.push(ETok::Ge);
                    i += 2;
                } else {
                    out.push(ETok::Gt);
                    i += 1;
                }
            }
            '\'' | '"' => {
                let quote = c;
                i += 1;
                let mut s = String::new();
                while i < chars.len() && chars[i] != quote {
                    if chars[i] == '\\' && i + 1 < chars.len() {
                        i += 1;
                        s.push(match chars[i] {
                            'n' => '\n',
                            'r' => '\r',
                            't' => '\t',
                            other => other,
                        });
                    } else {
                        s.push(chars[i]);
                    }
                    i += 1;
                }
                if i < chars.len() {
                    i += 1;
                }
                out.push(ETok::Str(s));
            }
            c if c.is_ascii_digit() => {
                let start = i;
                while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                    i += 1;
                }
                let text: String = chars[start..i].iter().collect();
                out.push(ETok::Num(text.parse().unwrap_or(0.0)));
            }
            c if c.is_alphabetic() || c == '_' => {
                let start = i;
                while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                    i += 1;
                }
                let word: String = chars[start..i].iter().collect();
                match word.as_str() {
                    "and" => out.push(ETok::And),
                    "or" => out.push(ETok::Or),
                    "not" => out.push(ETok::Bang),
                    _ => out.push(ETok::Ident(word)),
                }
            }
            _ => {
                i += 1;
            }
        }
    }
    out
}

struct Parser<'a> {
    toks: Vec<ETok>,
    pos: usize,
    scope: &'a Map<String, Value>,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&ETok> {
        self.toks.get(self.pos)
    }
    fn next(&mut self) -> Option<ETok> {
        let t = self.toks.get(self.pos).cloned();
        if t.is_some() {
            self.pos += 1;
        }
        t
    }
    fn eat(&mut self, tok: &ETok) -> bool {
        if self.peek() == Some(tok) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    fn parse(&mut self) -> Value {
        self.ternary()
    }

    fn ternary(&mut self) -> Value {
        let cond = self.logical_or();
        if self.eat(&ETok::Question) {
            let a = self.ternary();
            self.eat(&ETok::Colon);
            let b = self.ternary();
            return if truthy(&cond) { a } else { b };
        }
        cond
    }
    fn logical_or(&mut self) -> Value {
        let mut left = self.logical_and();
        while self.eat(&ETok::Or) {
            let right = self.logical_and();
            left = if truthy(&left) { left } else { right };
        }
        left
    }
    fn logical_and(&mut self) -> Value {
        let mut left = self.equality();
        while self.eat(&ETok::And) {
            let right = self.equality();
            left = if truthy(&left) { right } else { left };
        }
        left
    }
    fn equality(&mut self) -> Value {
        let mut left = self.comparison();
        loop {
            if self.eat(&ETok::Eq) {
                let r = self.comparison();
                left = json!(loose_eq(&left, &r));
            } else if self.eat(&ETok::Ne) {
                let r = self.comparison();
                left = json!(!loose_eq(&left, &r));
            } else {
                break;
            }
        }
        left
    }
    fn comparison(&mut self) -> Value {
        let mut left = self.additive();
        loop {
            if self.eat(&ETok::Lt) {
                let r = self.additive();
                left = json!(compare_vals(&left, &r) < 0);
            } else if self.eat(&ETok::Gt) {
                let r = self.additive();
                left = json!(compare_vals(&left, &r) > 0);
            } else if self.eat(&ETok::Le) {
                let r = self.additive();
                left = json!(compare_vals(&left, &r) <= 0);
            } else if self.eat(&ETok::Ge) {
                let r = self.additive();
                left = json!(compare_vals(&left, &r) >= 0);
            } else {
                break;
            }
        }
        left
    }
    fn additive(&mut self) -> Value {
        let mut left = self.multiplicative();
        loop {
            if self.eat(&ETok::Plus) {
                let r = self.multiplicative();
                left = match (&left, &r) {
                    (Value::String(a), _) => Value::String(format!("{}{}", a, stringify(&r))),
                    (_, Value::String(b)) => Value::String(format!("{}{}", stringify(&left), b)),
                    _ => num_json(to_num(&left) + to_num(&r)),
                };
            } else if self.eat(&ETok::Minus) {
                let r = self.multiplicative();
                left = num_json(to_num(&left) - to_num(&r));
            } else {
                break;
            }
        }
        left
    }
    fn multiplicative(&mut self) -> Value {
        let mut left = self.unary();
        loop {
            if self.eat(&ETok::Star) {
                let r = self.unary();
                left = num_json(to_num(&left) * to_num(&r));
            } else if self.eat(&ETok::Slash) {
                let r = self.unary();
                let d = to_num(&r);
                left = if d == 0.0 {
                    json!(0)
                } else {
                    num_json(to_num(&left) / d)
                };
            } else {
                break;
            }
        }
        left
    }
    fn unary(&mut self) -> Value {
        if self.eat(&ETok::Bang) {
            return json!(!truthy(&self.unary()));
        }
        if self.eat(&ETok::Minus) {
            return num_json(-to_num(&self.unary()));
        }
        self.postfix()
    }
    fn postfix(&mut self) -> Value {
        let mut value = self.primary();
        loop {
            if self.eat(&ETok::Dot) {
                let name = match self.next() {
                    Some(ETok::Ident(s)) | Some(ETok::Var(s)) => s,
                    Some(ETok::Str(s)) => s,
                    _ => break,
                };
                value = get_property(&value, &name);
            } else if self.eat(&ETok::LBracket) {
                let key = self.ternary();
                self.eat(&ETok::RBracket);
                value = get_property(&value, &stringify(&key));
            } else {
                break;
            }
        }
        value
    }
    fn primary(&mut self) -> Value {
        match self.next() {
            Some(ETok::Var(name)) => self.scope.get(&name).cloned().unwrap_or(Value::Null),
            Some(ETok::Ident(name)) => match name.as_str() {
                "true" => json!(true),
                "false" => json!(false),
                "null" | "undefined" => Value::Null,
                other => self.scope.get(other).cloned().unwrap_or(Value::Null),
            },
            Some(ETok::Str(s)) => Value::String(s),
            Some(ETok::Num(n)) => {
                if n.fract() == 0.0 {
                    json!(n as i64)
                } else {
                    json!(n)
                }
            }
            Some(ETok::LParen) => {
                let v = self.ternary();
                self.eat(&ETok::RParen);
                v
            }
            _ => Value::Null,
        }
    }
}

fn eval_expr(expr: &str, scope: &Map<String, Value>) -> Value {
    let toks = lex_expr(expr);
    if toks.is_empty() {
        return Value::Null;
    }
    let mut parser = Parser {
        toks,
        pos: 0,
        scope,
    };
    parser.parse()
}

fn num_json(n: f64) -> Value {
    if n.fract() == 0.0 && n.abs() < 9_007_199_254_740_992.0 {
        json!(n as i64)
    } else {
        json!(n)
    }
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

fn to_num(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        Value::String(s) => s.trim().parse().unwrap_or(0.0),
        Value::Bool(b) if *b => 1.0,
        _ => 0.0,
    }
}

fn stringify(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::Bool(b) => {
            if *b {
                "true".into()
            } else {
                "false".into()
            }
        }
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(f) = n.as_f64() {
                if f.fract() == 0.0 && f.abs() < 9_007_199_254_740_992.0 {
                    (f as i64).to_string()
                } else {
                    f.to_string()
                }
            } else {
                n.to_string()
            }
        }
        Value::String(s) => s.clone(),
        Value::Array(_) | Value::Object(_) => serde_json::to_string(v).unwrap_or_default(),
    }
}

fn loose_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::String(x), Value::String(y)) => x == y,
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Number(_), Value::String(_)) | (Value::String(_), Value::Number(_)) => {
            to_num(a) == to_num(b)
        }
        _ => a == b,
    }
}

fn compare_vals(a: &Value, b: &Value) -> i32 {
    if let (Some(x), Some(y)) = (a.as_f64(), b.as_f64()) {
        return if x < y {
            -1
        } else if x > y {
            1
        } else {
            0
        };
    }
    if let (Some(x), Some(y)) = (a.as_str(), b.as_str()) {
        return match x.cmp(y) {
            std::cmp::Ordering::Less => -1,
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Greater => 1,
        };
    }
    let x = to_num(a);
    let y = to_num(b);
    if x < y {
        -1
    } else if x > y {
        1
    } else {
        0
    }
}

fn get_property(value: &Value, key: &str) -> Value {
    match value {
        Value::Object(obj) => {
            if let Some(v) = obj.get(key) {
                return v.clone();
            }
            if key == "length" {
                return json!(obj.len());
            }
            Value::Null
        }
        Value::Array(arr) => {
            if key == "length" {
                return json!(arr.len());
            }
            if let Ok(idx) = key.parse::<usize>() {
                return arr.get(idx).cloned().unwrap_or(Value::Null);
            }
            Value::Null
        }
        Value::String(s) => {
            if key == "length" {
                return json!(s.chars().count());
            }
            if let Ok(idx) = key.parse::<usize>() {
                return s
                    .chars()
                    .nth(idx)
                    .map(|c| Value::String(c.to_string()))
                    .unwrap_or(Value::Null);
            }
            Value::Null
        }
        _ => Value::Null,
    }
}

fn html_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn split_top(s: &str, sep: char) -> Vec<String> {
    let mut parts = Vec::new();
    let mut depth = 0i32;
    let mut quote: Option<char> = None;
    let mut cur = String::new();
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if let Some(q) = quote {
            cur.push(c);
            if c == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if c == '\'' || c == '"' {
            quote = Some(c);
            cur.push(c);
            i += 1;
            continue;
        }
        if c == '(' || c == '[' {
            depth += 1;
            cur.push(c);
            i += 1;
            continue;
        }
        if c == ')' || c == ']' {
            depth -= 1;
            cur.push(c);
            i += 1;
            continue;
        }
        if c == sep && depth == 0 {
            // Don't split on `||` when sep is '|'.
            if sep == '|' && i + 1 < chars.len() && chars[i + 1] == '|' {
                cur.push(c);
                i += 1;
                continue;
            }
            parts.push(cur.clone());
            cur.clear();
            i += 1;
            continue;
        }
        cur.push(c);
        i += 1;
    }
    parts.push(cur);
    parts
}

fn eval_output(raw: &str, scope: &Map<String, Value>) -> String {
    let parts = split_top(raw, '|');
    if parts.is_empty() {
        return String::new();
    }
    let first = parts[0].trim().trim_start_matches('$');
    // Keep full expression with `$` prefixes: first part is like `$post.title`; eval_expr handles `$`.
    let first_expr = parts[0].trim();
    let _ = first;
    let mut value = eval_expr(first_expr, scope);
    let mut safe = false;
    for part in parts.iter().skip(1) {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let (name, args_raw) = match part.split_once(':') {
            Some((n, a)) => (n.trim(), Some(a)),
            None => (part, None),
        };
        let args: Vec<Value> = match args_raw {
            Some(a) => split_top(a, ':')
                .iter()
                .map(|x| {
                    let t = x.trim();
                    if t.len() >= 2
                        && ((t.starts_with('\'') && t.ends_with('\''))
                            || (t.starts_with('"') && t.ends_with('"')))
                    {
                        Value::String(t[1..t.len() - 1].to_string())
                    } else {
                        eval_expr(t, scope)
                    }
                })
                .collect(),
            None => Vec::new(),
        };
        let (new_val, new_safe) = apply_filter(name, value, &args, safe);
        value = new_val;
        safe = new_safe;
    }
    let text = stringify(&value);
    if safe { text } else { html_escape(&text) }
}

fn apply_filter(name: &str, value: Value, args: &[Value], was_safe: bool) -> (Value, bool) {
    match name {
        "raw" | "safe" => (value, true),
        "escape" | "e" => (Value::String(html_escape(&stringify(&value))), true),
        "date" => {
            let fmt = args.first().map(stringify);
            let fmt = fmt.as_deref();
            let raw = stringify(&value);
            let formatted = lill_core::util::format_date(&raw, fmt);
            (Value::String(formatted), was_safe)
        }
        "default" => {
            let is_empty = matches!(&value, Value::Null)
                || value.as_str().map(|s| s.is_empty()).unwrap_or(false);
            if is_empty {
                (args.first().cloned().unwrap_or(Value::Null), was_safe)
            } else {
                (value, was_safe)
            }
        }
        "truncate" => {
            let n = args
                .first()
                .map(|v| to_num(v) as usize)
                .filter(|n| *n > 0)
                .unwrap_or(100);
            let suffix = args.get(1).map(stringify).unwrap_or_else(|| "…".into());
            let s = stringify(&value);
            let re = Regex::new(r"(?s)<[^>]*>").unwrap();
            let stripped = re.replace_all(&s, "").trim().to_string();
            let chars: Vec<char> = stripped.chars().collect();
            let out = if chars.len() > n {
                format!("{}{}", chars[..n].iter().collect::<String>(), suffix)
            } else {
                stripped
            };
            (Value::String(out), was_safe)
        }
        "upper" => (Value::String(stringify(&value).to_uppercase()), was_safe),
        "lower" => (Value::String(stringify(&value).to_lowercase()), was_safe),
        "length" | "count" => {
            let len = match &value {
                Value::Array(a) => a.len(),
                Value::Object(o) => o.len(),
                Value::String(s) => s.chars().count(),
                Value::Null => 0,
                _ => 0,
            };
            (json!(len), was_safe)
        }
        "json" => (
            Value::String(serde_json::to_string(&value).unwrap_or_else(|_| "null".into())),
            was_safe,
        ),
        "nl2br" => {
            let escaped = html_escape(&stringify(&value)).replace('\n', "<br>");
            (Value::String(escaped), true)
        }
        "urlencode" => (
            Value::String(
                percent_encoding::utf8_percent_encode(
                    &stringify(&value),
                    percent_encoding::NON_ALPHANUMERIC,
                )
                .to_string(),
            ),
            was_safe,
        ),
        "strip" => {
            let re = Regex::new(r"(?s)<[^>]*>").unwrap();
            (
                Value::String(re.replace_all(&stringify(&value), "").to_string()),
                was_safe,
            )
        }
        "number" => {
            let n = to_num(&value) as i64;
            (json!(n), was_safe)
        }
        _ => (value, was_safe),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn renders_includes_conditions_loops_filters() {
        let dir = std::env::temp_dir().join(format!("lill-template-test-{}", std::process::id()));
        let theme = dir.join("demo");
        fs::create_dir_all(&theme).unwrap();
        fs::write(theme.join("index.html"), "{include header}{if $posts}{loop $posts as $post}<a href=\"{$post.url}\">{$post.title}</a>{/loop}{else}<p>empty</p>{/if}{$site.name|default:'x'}{$site.name|escape}").unwrap();
        fs::write(theme.join("header.html"), "<header>{$site.name}</header>").unwrap();
        let engine = ThemeEngine::new(dir.clone());
        let scope = serde_json::json!({
            "posts": [{"url": "/a/", "title": "A"}, {"url": "/b/", "title": "B & C"}],
            "site": {"name": "lill <rust>"}
        });
        let html = engine
            .render_page("demo", "index", scope.as_object().unwrap())
            .unwrap();
        assert!(html.contains("<header>lill &lt;rust&gt;</header>"));
        assert!(html.contains("<a href=\"/a/\">A</a>"));
        assert!(html.contains("<a href=\"/b/\">B &amp; C</a>"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn supports_output_filters_and_ternary() {
        let scope = json!({"n": 3, "s": "<x>", "ok": true});
        let map = scope.as_object().unwrap();
        assert_eq!(eval_output("$n", map), "3");
        assert_eq!(eval_output("$s", map), "&lt;x&gt;");
        assert_eq!(eval_output("$s|raw", map), "<x>");
        assert_eq!(eval_output("$s|strip", map), "");
        assert_eq!(eval_expr("$n > 2 ? 'yes' : 'no'", map), json!("yes"));
        assert_eq!(eval_expr("$ok && $n + 1", map), json!(4));
    }
}
