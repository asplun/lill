use super::*;

pub async fn site_bootstrap(
    State(ctx): State<AppCtx>,
    Query(query): QueryMap,
    headers: HeaderMap,
) -> Response {
    let conn = ctx.conn();
    let page = q(&query, "page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1);
    let comment_page = q(&query, "commentPage").and_then(|v| v.parse::<i64>().ok());
    let (status, data) = service::build_bootstrap(
        &ctx,
        &conn,
        &service::BootstrapQuery {
            path: q(&query, "path"),
            type_param: q(&query, "type"),
            slug_param: q(&query, "slug"),
            page,
            q: q(&query, "q").unwrap_or(""),
            month: q(&query, "month").unwrap_or(""),
            cat: q(&query, "cat").unwrap_or(""),
            comment_page,
            comment_sort: q(&query, "commentSort"),
            cookie: header(&headers, "cookie"),
        },
    );
    if data.get("error").is_some() && q(&query, "path").is_none() {
        let msg = data["error"].as_str().unwrap_or("内容不存在").to_string();
        return err(status, msg).into_response();
    }
    (
        StatusCode::from_u16(status).unwrap_or(StatusCode::OK),
        Json(json!({"code":0,"message":"ok","data":data})),
    )
        .into_response()
}

pub async fn site_routes(State(ctx): State<AppCtx>) -> Json<Value> {
    let conn = ctx.conn();
    let (theme_id, paths) = service::list_publish_paths(&ctx, &conn);
    ok(json!({ "themeId": theme_id, "paths": paths }))
}

pub async fn site_snapshot(
    State(ctx): State<AppCtx>,
    headers: HeaderMap,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let expected = internal_token(&ctx.cfg.jwt_secret);
    let provided = header(&headers, "x-lill-internal").unwrap_or("");
    if provided.len() != expected.len()
        || provided
            .bytes()
            .zip(expected.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            != 0
    {
        return Err(err(401, "未授权访问"));
    }
    let version = ctx.render_version();
    let conn = ctx.conn();
    let (theme_id, paths) = service::list_publish_paths(&ctx, &conn);
    let mut routes = Map::new();
    for path in &paths {
        let (status, data) = service::build_bootstrap(
            &ctx,
            &conn,
            &service::BootstrapQuery {
                path: Some(path),
                page: 1,
                ..Default::default()
            },
        );
        if status != 404 && data.get("error").is_none() {
            routes.insert(path.clone(), data);
        }
    }
    if ctx.render_version() != version {
        return Err(err(409, "快照期间内容已更新，请重新请求"));
    }
    Ok(ok(
        json!({ "version": version, "themeId": theme_id, "paths": routes.keys().cloned().collect::<Vec<_>>(), "routes": routes }),
    ))
}
