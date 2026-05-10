---
description: How to push changes to GitHub for Vercel deployment
---

When the user asks you to "push to git" or "push changes to GitHub", follow these steps to ensure Vercel successfully triggers a deployment:

1. **Verify Git Author Config**: Vercel will ignore the push if the commit author doesn't match the linked GitHub account (`bedotaha11@gmail.com`). Ensure the local git config is correct before committing.
```bash
git config user.email "bedotaha11@gmail.com"
git config user.name "bedotaha1"
```

2. **Stage and Commit all changes**:
```bash
git add -A
git commit -m "Your descriptive commit message here"
```

3. **Push to main branch**:
```bash
git push origin main
```

4. Notify the user that the changes have been pushed and Vercel will now automatically deploy.
