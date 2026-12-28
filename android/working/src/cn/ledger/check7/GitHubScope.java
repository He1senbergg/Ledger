package cn.ledger.check7;

import java.net.URI;
import java.util.Locale;

final class GitHubScope {
    private final String site,repo;
    GitHubScope(String owner,String site){
        this.site=site;
        String suffix;
        switch(site){
            case "finance":suffix="financeledger-data";break;
            case "life":suffix="lifeledger";break;
            case "time":suffix="timeledger-data";break;
            case "learn":suffix="learnledger-data";break;
            case "weekly":suffix="weeklyledger-data";break;
            default:throw new IllegalArgumentException();
        }
        repo=owner+"/"+suffix;
    }
    boolean allows(String method,String url){
        URI uri=URI.create(url);
        if(!"https".equals(uri.getScheme())||!"api.github.com".equals(uri.getRawAuthority())||uri.getFragment()!=null)return false;
        String path=uri.getRawPath().toLowerCase(Locale.ROOT);
        String root="/repos/"+repo;
        if(!path.equals(root)&&!path.startsWith(root+"/"))return false;
        if(path.contains("%2e")||path.contains("%2f")||path.contains("%5c")||path.contains("%25")
            ||path.contains("//")||!uri.normalize().getRawPath().equals(uri.getRawPath()))return false;
        String route=path.substring(root.length());
        if("GET".equals(method))return true;
        if("PUT".equals(method))return ("finance".equals(site)||"learn".equals(site)||"time".equals(site))&&route.startsWith("/contents/");
        return "POST".equals(method)&&"finance".equals(site)&&route.equals("/dispatches");
    }
    boolean commit(String method,String url,String name){
        return "finance".equals(site)&&"POST".equals(method)&&"https://api.github.com/graphql".equals(url)&&repo.equalsIgnoreCase(name);
    }
}
