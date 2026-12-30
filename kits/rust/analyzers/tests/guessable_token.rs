mod common;

use common::Folder;

fn lines(code: &str) -> Vec<usize> {
    let (_, out, err) = Folder::new(&[("main.rs", code)]).run(&[]);
    assert!(err.is_empty(), "{err:?}: {code}");
    out.iter()
        .filter(|line| line.contains(": guessable-token: "))
        .map(|line| line.split(':').nth(1).unwrap().parse().unwrap())
        .collect()
}

fn in_function(body: &str) -> String {
    format!("use rand::{{SeedableRng, rngs::StdRng}};\nfn a(entropy: &[u8]) {{ {body} }}\n")
}

#[test]
fn reports_constant_or_zero_from_seed_tokens() {
    for body in [
        "let token = StdRng::from_seed([0u8; 32]).next_u64();",
        "let mut rng = StdRng::from_seed([0u8; 32]); let token = rng.random::<u64>();",
        "let mut rng = StdRng::from_seed([1, 2, 3, 4]); let mut token = [0u8; 32]; rng.fill_bytes(&mut token);",
        "let token = ChaCha20Rng::from_seed(*b\"01234567890123456789012345678901\").next_u64();",
        "let token = StdRng::from_seed(Default::default()).next_u64();",
        "let seed = [0u8; 32]; let token = StdRng::from_seed(seed).next_u64();",
        "const SEED: [u8; 32] = [0u8; 32]; let token = StdRng::from_seed(SEED).next_u64();",
        "let mut seed = [0u8; 32]; seed = [7u8; 32]; let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; seed.as_mut(); seed = [7u8; 32]; let token = StdRng::from_seed(seed).next_u64();",
        "let seed = [0u8; 32]; let first = seed.as_ref(); let same = seed[0] ^ 1; let token = StdRng::from_seed(seed).next_u64();",
        "let token = StdRng::from_seed(hex!(\"0000\")).next_u64();",
        "let seed = [0u8; 32]; let token = StdRng::from_seed(seed.into()).next_u64();",
    ] {
        assert_eq!(lines(&in_function(body)), [2], "{body}");
    }
}

#[test]
fn passes_dynamic_or_filled_from_seed_tokens() {
    for body in [
        "let mut seed = [0u8; 32]; getrandom::fill(&mut seed); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; seed.copy_from_slice(entropy); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; seed[0] = entropy[0]; let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; getrandom::fill(seed.as_mut()); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = <StdRng as SeedableRng>::Seed::default(); OsRng.fill_bytes(seed.as_mut()); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; getrandom::fill(seed.as_mut_slice()); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; getrandom::fill(seed[..].as_mut()); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; for (to, from) in seed.iter_mut().zip(entropy) { *to = *from; } let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; let (low, high) = seed.split_at_mut(16); low.copy_from_slice(entropy); high.copy_from_slice(entropy); let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; for part in seed.chunks_exact_mut(8) { part.copy_from_slice(entropy); } let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; seed[0] ^= entropy[0]; let token = StdRng::from_seed(seed).next_u64();",
        "let mut seed = [0u8; 32]; seed[0] += entropy[0]; let token = StdRng::from_seed(seed).next_u64();",
        "let seed: [u8; 32] = rand::random(); let token = StdRng::from_seed(seed).next_u64();",
        "let wait = StdRng::from_seed([0u8; 32]).next_u64();",
    ] {
        assert_eq!(lines(&in_function(body)), [0_usize; 0], "{body}");
    }

    let param = "use rand::{SeedableRng, rngs::StdRng};\nfn a(seed: [u8; 32]) { let token = StdRng::from_seed(seed).next_u64(); }\n";
    assert_eq!(lines(param), [0_usize; 0]);
}
